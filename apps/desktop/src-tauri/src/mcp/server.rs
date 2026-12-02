//! The local MCP server: one per signed-in user who allowed agents, on
//! 127.0.0.1, behind a bearer token, refusing browsers.

use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;

use axum::extract::{Request, State};
use axum::http::{header::AUTHORIZATION, StatusCode};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use cord_core::agents::{self, AgentSettings};
use rmcp::transport::streamable_http_server::session::local::LocalSessionManager;
use rmcp::transport::streamable_http_server::{StreamableHttpServerConfig, StreamableHttpService};
use serde::Serialize;
use tokio::sync::{Mutex, Notify};
use tokio_util::sync::CancellationToken;

use crate::core::Shared;
use crate::mcp::tools::{now_ms, Access, CordMcp};

/// Written beside the data while the server runs, for the stdio bridge.
pub const PORT_FILE: &str = "mcp.json";

pub struct Running {
    pub user: String,
    pub settings: AgentSettings,
    pub port: u16,
    /// When it started (unix ms).
    pub since: i64,
    pub cancel: CancellationToken,
}

/// One live MCP session, as the Agents tab lists it.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClientInfo {
    pub id: u64,
    pub name: String,
    pub version: String,
    pub connected_at: i64,
    pub last_call: Option<i64>,
    pub calls: u64,
}

/// Live sessions by id. Each session removes itself when it ends.
#[derive(Clone, Default)]
pub struct Clients(Arc<std::sync::Mutex<HashMap<u64, ClientInfo>>>);

static NEXT_ID: AtomicU64 = AtomicU64::new(1);

impl Clients {
    pub fn list(&self) -> Vec<ClientInfo> {
        let mut v: Vec<ClientInfo> = self.0.lock().map(|m| m.values().cloned().collect()).unwrap_or_default();
        v.sort_by_key(|c| c.connected_at);
        v
    }

    pub fn next_id() -> u64 {
        NEXT_ID.fetch_add(1, Ordering::Relaxed)
    }

    pub fn connected(&self, id: u64, name: &str, version: &str) {
        if let Ok(mut m) = self.0.lock() {
            let info = ClientInfo { id, name: name.to_owned(), version: version.to_owned(), connected_at: now_ms(), last_call: None, calls: 0 };
            m.insert(id, info);
        }
    }

    pub fn called(&self, id: u64) {
        if let Ok(mut m) = self.0.lock() {
            if let Some(c) = m.get_mut(&id) {
                c.last_call = Some(now_ms());
                c.calls += 1;
            }
        }
    }

    /// Returns whether the session was listed.
    pub fn gone(&self, id: u64) -> bool {
        self.0.lock().map(|mut m| m.remove(&id).is_some()).unwrap_or(false)
    }
}

pub fn emit_clients(events: Option<&tauri::AppHandle>, clients: &Clients) {
    if let Some(app) = events {
        use tauri::Emitter;
        let _ = app.emit("agents-clients", clients.list());
    }
}

#[derive(Default)]
pub struct McpState {
    running: Mutex<Option<Running>>,
    /// Wakes the server task when agent settings or the device switch change.
    pub wake: Notify,
    pub clients: Clients,
}

impl McpState {
    pub async fn port(&self) -> Option<u16> {
        self.running.lock().await.as_ref().map(|r| r.port)
    }

    pub async fn since(&self) -> Option<i64> {
        self.running.lock().await.as_ref().map(|r| r.since)
    }
}

pub async fn start(
    core: Shared,
    events: Option<tauri::AppHandle>,
    clients: Clients,
    user: String,
    settings: AgentSettings,
) -> std::io::Result<Running> {
    let cancel = CancellationToken::new();
    let access = Arc::new(Access {
        vaults: settings.vaults.iter().cloned().collect(),
        edit: settings.edit,
        disabled: settings.disabled_tools.iter().cloned().collect(),
        blocked: settings.blocked_clients.iter().cloned().collect(),
    });
    let (c, u) = (core.clone(), user.clone());
    let service = StreamableHttpService::new(
        move || Ok(CordMcp::new(c.clone(), events.clone(), u.clone(), access.clone()).with_clients(clients.clone())),
        LocalSessionManager::default().into(),
        StreamableHttpServerConfig::default()
            .with_cancellation_token(cancel.child_token())
            .with_json_response(true)
            // Any request with an Origin header comes from a browser page: refuse it.
            .enforce_origin_validation(),
    );
    let hash = Arc::new(settings.token_hash.clone().unwrap_or_default());
    let router = axum::Router::new()
        .nest_service("/mcp", service)
        .layer(middleware::from_fn_with_state(hash, require_token));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await?;
    let port = listener.local_addr()?.port();
    let stop = cancel.clone();
    tokio::spawn(async move {
        let _ = axum::serve(listener, router).with_graceful_shutdown(async move { stop.cancelled().await }).await;
    });
    Ok(Running { user, settings, port, since: now_ms(), cancel })
}

async fn require_token(State(hash): State<Arc<String>>, req: Request, next: Next) -> Response {
    let given = req.headers().get(AUTHORIZATION).and_then(|v| v.to_str().ok()).and_then(|v| v.strip_prefix("Bearer "));
    match given {
        Some(token) if agents::token_matches(&hash, token) => next.run(req).await,
        _ => StatusCode::UNAUTHORIZED.into_response(),
    }
}

/// Make the running server match who is signed in and what they allowed:
/// start, stop, or restart it. Returns when a pause ends, if one is on.
pub async fn reconcile(core: Shared, events: Option<tauri::AppHandle>, state: &McpState) -> Option<i64> {
    let now = now_ms();
    let device_on = agents::device(&core.layout).enabled;
    let settings = core.user_id().and_then(|user| agents::load(&core.layout, &user).ok().map(|s| (user, s)));
    let resume = settings.as_ref().and_then(|(_, s)| if s.paused(now) { s.paused_until } else { None });
    let want = settings.filter(|(_, s)| device_on && s.allow && s.token_hash.is_some() && !s.paused(now));
    let mut running = state.running.lock().await;
    let same = match (running.as_ref(), want.as_ref()) {
        (Some(r), Some((u, s))) => &r.user == u && &r.settings == s,
        (None, None) => true,
        _ => false,
    };
    if same {
        return resume;
    }
    let port_file = core.layout.root().join(PORT_FILE);
    if let Some(r) = running.take() {
        r.cancel.cancel();
        let _ = std::fs::remove_file(&port_file);
    }
    if let Some((user, settings)) = want {
        match start(core.clone(), events.clone(), state.clients.clone(), user, settings).await {
            Ok(r) => {
                let _ = std::fs::write(&port_file, serde_json::json!({ "port": r.port }).to_string());
                *running = Some(r);
            }
            Err(e) => eprintln!("[mcp] could not start the agent server: {e}"),
        }
    }
    // The sidebar and the Agents page show whether the server runs.
    if let Some(app) = &events {
        use tauri::Emitter;
        let r = running.as_ref();
        let _ = app.emit("agents-status", serde_json::json!({ "port": r.map(|r| r.port), "since": r.map(|r| r.since) }));
    }
    resume
}

/// Keeps the server in step: reconciles when someone signs in or out, when
/// settings change, or when a pause ends. Sleeps the rest of the time.
pub async fn follow(core: Shared, events: Option<tauri::AppHandle>, state: &McpState) {
    loop {
        let resume = reconcile(core.clone(), events.clone(), state).await;
        let wait = resume.map(|t| std::time::Duration::from_millis(u64::try_from(t - now_ms()).unwrap_or(0) + 50));
        tokio::select! {
            _ = state.wake.notified() => {}
            _ = core.user_changed.notified() => {}
            _ = async {
                match wait {
                    Some(d) => tokio::time::sleep(d).await,
                    None => std::future::pending::<()>().await,
                }
            } => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mcp::tools::tests::{world, World};
    use rmcp::model::{CallToolRequestParams, ClientCapabilities, ClientConfig, Implementation};
    use rmcp::transport::streamable_http_client::StreamableHttpClientTransportConfig;
    use rmcp::transport::StreamableHttpClientTransport;
    use rmcp::ServiceExt;

    fn settings(w: &World, edit: bool) -> (AgentSettings, String) {
        let token = agents::new_token(&w.core.layout, &w.user).unwrap();
        let mut s = agents::load(&w.core.layout, &w.user).unwrap();
        s.allow = true;
        s.edit = edit;
        s.vaults = vec![w.open.clone()];
        agents::save(&w.core.layout, &w.user, &s).unwrap();
        (s, token)
    }

    #[tokio::test]
    async fn a_client_with_the_token_sees_the_tools() {
        let w = world();
        let (s, token) = settings(&w, false);
        let running = start(w.core.clone(), None, Clients::default(), w.user.clone(), s).await.unwrap();
        let url = format!("http://127.0.0.1:{}/mcp", running.port);
        let transport = StreamableHttpClientTransport::from_config(StreamableHttpClientTransportConfig::with_uri(url).auth_header(token));
        let client = ClientConfig::new(ClientCapabilities::default(), Implementation::new("cord-test", "0"))
            .serve(transport)
            .await
            .unwrap();
        let tools = client.list_tools(Default::default()).await.unwrap();
        let names: Vec<String> = tools.tools.iter().map(|t| t.name.to_string()).collect();
        assert!(names.contains(&"read_note".to_string()), "{names:?}");
        assert!(!names.contains(&"create_note".to_string()), "no write tools while editing is off");
        let r = client.call_tool(CallToolRequestParams::new("list_vaults")).await.unwrap();
        assert_ne!(r.is_error, Some(true));
        client.cancel().await.unwrap();
        running.cancel.cancel();
    }

    #[tokio::test]
    async fn the_bridge_survives_a_server_restart() {
        use crate::mcp::bridge::Link;
        let w = world();
        let (s, token) = settings(&w, false);
        let port_file = w._dir.path().join("mcp-test.json");
        let first = start(w.core.clone(), None, Clients::default(), w.user.clone(), s.clone()).await.unwrap();
        std::fs::write(&port_file, serde_json::json!({ "port": first.port }).to_string()).unwrap();
        let mut link = Link::new(port_file.clone(), &token);
        let init = r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"t","version":"0"}}}"#;
        assert!(link.forward(init).await.unwrap()[0].contains("\"result\""));
        link.forward(r#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#).await.unwrap();
        let list = r#"{"jsonrpc":"2.0","id":2,"method":"tools/list"}"#;
        assert!(link.forward(list).await.unwrap()[0].contains("read_note"));

        // Lock and unlock: a new server on a new port, which knows no sessions.
        first.cancel.cancel();
        let second = start(w.core.clone(), None, Clients::default(), w.user.clone(), s).await.unwrap();
        std::fs::write(&port_file, serde_json::json!({ "port": second.port }).to_string()).unwrap();
        let again = link.forward(r#"{"jsonrpc":"2.0","id":3,"method":"tools/list"}"#).await.unwrap();
        assert!(again[0].contains("read_note"), "{again:?}");
        second.cancel.cancel();
    }

    #[tokio::test]
    async fn no_token_or_a_browser_is_refused() {
        let w = world();
        let (s, token) = settings(&w, false);
        let running = start(w.core.clone(), None, Clients::default(), w.user.clone(), s).await.unwrap();
        let url = format!("http://127.0.0.1:{}/mcp", running.port);
        let init = r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"t","version":"0"}}}"#;
        let http = reqwest::Client::new();
        let post = |auth: Option<&str>, origin: Option<&str>| {
            let mut r = http
                .post(&url)
                .header("content-type", "application/json")
                .header("accept", "application/json, text/event-stream")
                .body(init);
            if let Some(a) = auth {
                r = r.bearer_auth(a);
            }
            if let Some(o) = origin {
                r = r.header("origin", o);
            }
            r.send()
        };
        assert_eq!(post(None, None).await.unwrap().status(), 401);
        assert_eq!(post(Some("wrong"), None).await.unwrap().status(), 401);
        assert!(!post(Some(&token), Some("https://evil.example")).await.unwrap().status().is_success());
        assert!(post(Some(&token), None).await.unwrap().status().is_success());
        running.cancel.cancel();
    }

    #[tokio::test]
    async fn reconcile_follows_the_user_and_the_settings() {
        let w = world();
        let state = McpState::default();
        reconcile(w.core.clone(), None, &state).await;
        assert!(state.port().await.is_none(), "off by default");
        settings(&w, false);
        reconcile(w.core.clone(), None, &state).await;
        let port = state.port().await.expect("running");
        assert!(w.core.layout.root().join(PORT_FILE).is_file());
        reconcile(w.core.clone(), None, &state).await;
        assert_eq!(state.port().await, Some(port), "unchanged settings keep the server");
        w.core.sign_out();
        reconcile(w.core.clone(), None, &state).await;
        assert!(state.port().await.is_none(), "locking stops it");
        assert!(!w.core.layout.root().join(PORT_FILE).exists());
    }

    #[tokio::test]
    async fn the_device_switch_and_a_pause_stop_the_server() {
        let w = world();
        let state = McpState::default();
        let (mut s, _) = settings(&w, false);
        reconcile(w.core.clone(), None, &state).await;
        assert!(state.port().await.is_some());

        agents::set_device(&w.core.layout, &agents::DeviceSettings { enabled: false }).unwrap();
        reconcile(w.core.clone(), None, &state).await;
        assert!(state.port().await.is_none(), "off for the device");
        assert!(!w.core.layout.root().join(PORT_FILE).exists());
        agents::set_device(&w.core.layout, &agents::DeviceSettings { enabled: true }).unwrap();

        let until = now_ms() + 60_000;
        s.paused_until = Some(until);
        agents::save(&w.core.layout, &w.user, &s).unwrap();
        assert_eq!(reconcile(w.core.clone(), None, &state).await, Some(until), "says when to wake");
        assert!(state.port().await.is_none(), "paused");

        s.paused_until = Some(now_ms() - 1);
        agents::save(&w.core.layout, &w.user, &s).unwrap();
        assert_eq!(reconcile(w.core.clone(), None, &state).await, None);
        assert!(state.port().await.is_some(), "a pause in the past is over");
    }

    #[tokio::test]
    async fn follow_wakes_on_changes_without_polling() {
        let w = world();
        let state = Arc::new(McpState::default());
        let (st, core) = (state.clone(), w.core.clone());
        let task = tokio::spawn(async move { follow(core, None, &st).await });
        settings(&w, false);
        state.wake.notify_one();
        let mut up = false;
        for _ in 0..100 {
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
            if state.port().await.is_some() {
                up = true;
                break;
            }
        }
        assert!(up, "a wake starts the server");
        w.core.sign_out();
        let mut down = false;
        for _ in 0..100 {
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
            if state.port().await.is_none() {
                down = true;
                break;
            }
        }
        assert!(down, "signing out stops it");
        task.abort();
    }

    #[tokio::test]
    async fn clients_are_listed_and_blocked_ones_refused() {
        let w = world();
        let (mut s, token) = settings(&w, false);
        s.disabled_tools = vec!["backlinks".into()];
        agents::save(&w.core.layout, &w.user, &s).unwrap();
        let clients = Clients::default();
        let running = start(w.core.clone(), None, clients.clone(), w.user.clone(), s.clone()).await.unwrap();
        let url = format!("http://127.0.0.1:{}/mcp", running.port);
        let connect = |name: &'static str| {
            let transport = StreamableHttpClientTransport::from_config(StreamableHttpClientTransportConfig::with_uri(url.clone()).auth_header(token.clone()));
            ClientConfig::new(ClientCapabilities::default(), Implementation::new(name, "1.2")).serve(transport)
        };
        let client = connect("claude-code").await.unwrap();
        let names: Vec<String> = client.list_tools(Default::default()).await.unwrap().tools.iter().map(|t| t.name.to_string()).collect();
        assert!(!names.contains(&"backlinks".to_string()), "a switched-off tool is hidden");
        client.call_tool(CallToolRequestParams::new("list_vaults")).await.unwrap();
        let listed = clients.list();
        assert_eq!((listed.len(), listed[0].name.as_str(), listed[0].version.as_str(), listed[0].calls), (1, "claude-code", "1.2", 1));
        let logged = agents::activity(&w.core.layout, &w.user).unwrap();
        assert_eq!(logged[0].client.as_deref(), Some("claude-code"), "activity names the client");
        client.cancel().await.unwrap();
        running.cancel.cancel();

        s.blocked_clients = vec!["claude-code".into()];
        let running = start(w.core.clone(), None, clients.clone(), w.user.clone(), s).await.unwrap();
        let url = format!("http://127.0.0.1:{}/mcp", running.port);
        let transport = StreamableHttpClientTransport::from_config(StreamableHttpClientTransportConfig::with_uri(url).auth_header(token.clone()));
        let refused = ClientConfig::new(ClientCapabilities::default(), Implementation::new("claude-code", "1.2")).serve(transport).await;
        assert!(refused.is_err(), "a blocked client can't connect");
        running.cancel.cancel();
    }
}
