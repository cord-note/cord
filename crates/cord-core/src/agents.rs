//! What agents may do on this device, per user. Never synced.

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::layout::DataLayout;
use crate::Result;

pub const SETTINGS_FILE: &str = "agents.json";
pub const ACTIVITY_FILE: &str = "agent-activity.jsonl";
pub const MAX_ACTIVITY: usize = 200;
/// Device-wide switch, beside the data (not per user).
pub const DEVICE_FILE: &str = "agents-device.json";

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AgentSettings {
    /// The server runs only while this is on (and a token exists).
    pub allow: bool,
    /// Write tools are offered only while this is on.
    pub edit: bool,
    /// Vault ids agents may see.
    pub vaults: Vec<String>,
    /// SHA-256 of the token, hex. The token itself is never stored.
    pub token_hash: Option<String>,
    /// Agents are paused until this time (unix ms).
    pub paused_until: Option<i64>,
    /// Tools switched off one by one.
    pub disabled_tools: Vec<String>,
    /// Client names (from their MCP handshake) that may not connect.
    pub blocked_clients: Vec<String>,
}

impl AgentSettings {
    pub fn paused(&self, now: i64) -> bool {
        self.paused_until.is_some_and(|t| t > now)
    }
}

/// The device-wide switch. On unless turned off.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct DeviceSettings {
    pub enabled: bool,
}

impl Default for DeviceSettings {
    fn default() -> Self {
        Self { enabled: true }
    }
}

pub fn device(layout: &DataLayout) -> DeviceSettings {
    device_at(layout.root())
}

/// Read the switch from a data directory; used by the bridge too.
pub fn device_at(root: &std::path::Path) -> DeviceSettings {
    std::fs::read_to_string(root.join(DEVICE_FILE))
        .ok()
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_default()
}

pub fn set_device(layout: &DataLayout, settings: &DeviceSettings) -> Result<()> {
    let root = layout.root();
    std::fs::create_dir_all(root)?;
    let text = serde_json::to_string_pretty(settings).map_err(|e| crate::Error::Invalid(e.to_string()))?;
    let tmp = root.join(format!("{DEVICE_FILE}.tmp"));
    std::fs::write(&tmp, text)?;
    std::fs::rename(&tmp, root.join(DEVICE_FILE))?;
    Ok(())
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Activity {
    pub at: i64,
    pub tool: String,
    pub target: Option<String>,
    pub ok: bool,
    pub error: Option<String>,
    /// The client's name, when it gave one. Older entries have none.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub client: Option<String>,
}

pub fn load(layout: &DataLayout, user_id: &str) -> Result<AgentSettings> {
    let path = layout.user_dir(user_id)?.join(SETTINGS_FILE);
    match std::fs::read_to_string(&path) {
        // A damaged file means "nothing allowed", never an error that blocks unlock.
        Ok(text) => Ok(serde_json::from_str(&text).unwrap_or_default()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(AgentSettings::default()),
        Err(e) => Err(e.into()),
    }
}

pub fn save(layout: &DataLayout, user_id: &str, settings: &AgentSettings) -> Result<()> {
    let dir = layout.user_dir(user_id)?;
    std::fs::create_dir_all(&dir)?;
    let text = serde_json::to_string_pretty(settings).map_err(|e| crate::Error::Invalid(e.to_string()))?;
    let tmp = dir.join(format!("{SETTINGS_FILE}.tmp"));
    std::fs::write(&tmp, text)?;
    std::fs::rename(&tmp, dir.join(SETTINGS_FILE))?;
    Ok(())
}

/// Make a new token, keep only its hash, and return it once.
pub fn new_token(layout: &DataLayout, user_id: &str) -> Result<String> {
    let token = nanoid::nanoid!(32);
    let mut settings = load(layout, user_id)?;
    settings.token_hash = Some(hash(&token));
    save(layout, user_id, &settings)?;
    Ok(token)
}

pub fn token_matches(stored_hash: &str, token: &str) -> bool {
    !token.is_empty() && hash(token) == stored_hash
}

fn hash(token: &str) -> String {
    Sha256::digest(token.as_bytes()).iter().map(|b| format!("{b:02x}")).collect()
}

/// Append one entry, keeping the newest `MAX_ACTIVITY`.
pub fn log_activity(layout: &DataLayout, user_id: &str, entry: &Activity) -> Result<()> {
    let mut all = activity(layout, user_id)?;
    all.insert(0, entry.clone());
    all.truncate(MAX_ACTIVITY);
    let dir = layout.user_dir(user_id)?;
    std::fs::create_dir_all(&dir)?;
    let text: String = all.iter().rev().filter_map(|a| serde_json::to_string(a).ok()).map(|l| l + "\n").collect();
    let tmp = dir.join(format!("{ACTIVITY_FILE}.tmp"));
    std::fs::write(&tmp, text)?;
    std::fs::rename(&tmp, dir.join(ACTIVITY_FILE))?;
    Ok(())
}

/// Newest first. Unreadable lines are skipped.
pub fn activity(layout: &DataLayout, user_id: &str) -> Result<Vec<Activity>> {
    let path = layout.user_dir(user_id)?.join(ACTIVITY_FILE);
    let text = match std::fs::read_to_string(&path) {
        Ok(t) => t,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(e.into()),
    };
    Ok(text.lines().rev().filter_map(|l| serde_json::from_str(l).ok()).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn layout() -> (tempfile::TempDir, DataLayout) {
        let d = tempfile::tempdir().unwrap();
        let l = DataLayout::new(d.path());
        (d, l)
    }

    #[test]
    fn settings_default_to_off_and_round_trip() {
        let (_d, l) = layout();
        assert_eq!(load(&l, "u1").unwrap(), AgentSettings::default());
        let s = AgentSettings { allow: true, vaults: vec!["v1".into()], ..Default::default() };
        save(&l, "u1", &s).unwrap();
        assert_eq!(load(&l, "u1").unwrap(), s);
        assert!(load(&l, "u2").unwrap() == AgentSettings::default(), "per user");
    }

    #[test]
    fn a_new_token_replaces_the_old_and_only_its_hash_is_kept() {
        let (_d, l) = layout();
        let first = new_token(&l, "u1").unwrap();
        let second = new_token(&l, "u1").unwrap();
        assert_eq!(second.len(), 32);
        let hash = load(&l, "u1").unwrap().token_hash.unwrap();
        assert!(token_matches(&hash, &second));
        assert!(!token_matches(&hash, &first), "the old token stops working");
        let text = std::fs::read_to_string(l.user_dir("u1").unwrap().join(SETTINGS_FILE)).unwrap();
        assert!(!text.contains(&second), "the token itself is never stored");
    }

    #[test]
    fn the_activity_log_keeps_the_newest_entries() {
        let (_d, l) = layout();
        for i in 0..(MAX_ACTIVITY + 5) {
            log_activity(&l, "u1", &Activity { at: i as i64, tool: "search".into(), target: None, ok: true, error: None, client: None }).unwrap();
        }
        let all = activity(&l, "u1").unwrap();
        assert_eq!(all.len(), MAX_ACTIVITY);
        assert_eq!(all[0].at, (MAX_ACTIVITY + 4) as i64, "newest first");
    }

    #[test]
    fn the_device_switch_defaults_on_and_round_trips() {
        let (_d, l) = layout();
        assert!(device(&l).enabled);
        set_device(&l, &DeviceSettings { enabled: false }).unwrap();
        assert!(!device(&l).enabled);
        std::fs::write(l.root().join(DEVICE_FILE), "junk").unwrap();
        assert!(device(&l).enabled, "a damaged file falls back to on");
    }

    #[test]
    fn old_activity_lines_without_a_client_still_load() {
        let (_d, l) = layout();
        let dir = l.user_dir("u1").unwrap();
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join(ACTIVITY_FILE), "{\"at\":1,\"tool\":\"search\",\"target\":null,\"ok\":true,\"error\":null}
").unwrap();
        assert_eq!(activity(&l, "u1").unwrap()[0].client, None);
    }

    #[test]
    fn a_pause_ends_at_its_time() {
        let s = AgentSettings { paused_until: Some(100), ..Default::default() };
        assert!(s.paused(99));
        assert!(!s.paused(100));
    }
}
