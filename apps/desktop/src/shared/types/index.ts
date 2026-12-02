// DTOs that cross the IPC boundary.
// Plain data shapes only — no classes, no methods.
// The shapes that cross the IPC boundary to cord-core.

// ─── Auth ─────────────────────────────────────────────────────────────────────

export interface User {
  id: string;
  username: string;
  createdAt: number;
}

export interface AuthSession {
  userId: string;
  username: string;
  loggedInAt: number;
}

export interface RegisterInput {
  username: string;
  password: string;
}

export interface LoginInput {
  username: string;
  password: string;
}

/** A signed-in user as cord-core reports them. */
export interface AuthUser extends User {
  hasPin: boolean;
  hasRecoveryKey: boolean;
}

export interface LockScreenUser {
  id: string;
  username: string;
  hasPin: boolean;
  /** Too many wrong PINs: only the password works until the next password sign-in. */
  pinLocked: boolean;
}

export interface LockScreenState {
  /** Alphabetical. */
  users: LockScreenUser[];
  /** The last user who unlocked, if they still exist. */
  lastUserId: string | null;
}

export interface UnlockPinInput {
  userId: string;
  pin: string;
}

export type PinUnlockResult =
  | { ok: true; user: AuthUser }
  | { ok: false; triesLeft: number };

export interface SetPinInput {
  pin: string;
  /** Required when replacing an existing PIN. */
  password?: string;
}

export interface ChangePasswordInput {
  currentPassword: string;
  newPassword: string;
}

export interface IssueRecoveryKeyInput {
  /** Required when replacing an existing key. */
  password?: string;
}

export interface RecoveryKeyResult {
  /** Shown once; only its hash is stored. */
  recoveryKey: string;
}

export interface RecoverInput {
  username: string;
  recoveryKey: string;
  newPassword: string;
}

// ─── Vault ────────────────────────────────────────────────────────────────────

export interface Vault {
  id: string;
  name: string;
  description: string | null;
  color: string | null;
  createdAt: number;
  updatedAt: number;
  archivedAt: number | null;
}

export interface CreateVaultInput {
  name: string;
  description?: string;
  color?: string;
}

export interface UpdateVaultInput {
  name?: string;
  description?: string;
  color?: string;
}

// ─── Note ─────────────────────────────────────────────────────────────────────

/**
 * A plain `note` is one continuous document. A `notepad` is a flat sequence of
 * addressable blocks — its document schema is `doc → block+`, so no content can
 * exist outside a block.
 */
export type NoteKind = 'note' | 'notepad';

export interface Note {
  id: string;
  vaultId: string;
  title: string;
  bodyJson: string;       // serialised Tiptap JSON document — source of truth
  kind: NoteKind;
  isPinned: boolean;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

export interface NoteListItem {
  id: string;
  vaultId: string;
  title: string;
  kind: NoteKind;
  isPinned: boolean;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

export interface CreateNoteInput {
  vaultId: string;
  title?: string;
  bodyJson?: string;
  kind?: NoteKind;
}

export interface UpdateNoteInput {
  title?: string;
  bodyJson?: string;
  isPinned?: boolean;
}

export interface UnlinkedMention {
  noteId: string;
  noteTitle: string;
  excerpt: string;
  /** Block the match was found in — lets the UI scroll straight to it. */
  blockId: string;
}

// ─── Block ────────────────────────────────────────────────────────────────────

/**
 * A row of the `blocks` index. Derived from `notes.body_json` on every save and
 * replaced wholesale — never authored directly, never the source of truth.
 * Authored per-block data (tags, links) lives in `fragments` under the same id.
 */
export interface Block {
  id: string;
  noteId: string;
  vaultId: string;
  type: string;
  sort: number;
  level: number | null;
  text: string;
  refBlockId: string | null;
}

/** Resolved target of a `blockRef` node. */
export interface BlockRefTarget {
  blockId: string;
  noteId: string;
  noteTitle: string;
  type: string;
  /** The source block's Tiptap content, rendered read-only at the ref site. */
  contentJson: string;
}

// ─── Attachment ───────────────────────────────────────────────────────────────

/** An image stored beside the database; documents refer to it as `attachment:<id>`. */
export interface Attachment {
  id: string;
  vaultId: string;
  mime: string;
  size: number;
  sha256: string;
  createdAt: number;
  deletedAt: number | null;
}

export interface CreateAttachmentInput {
  vaultId: string;
  mime: string;
  dataBase64: string;
}

// ─── Link ─────────────────────────────────────────────────────────────────────

export interface NoteLink {
  id: string;
  fromNoteId: string;
  toNoteId: string;
}

export interface NoteLinks {
  outbound: NoteLink[];
  backlinks: NoteLink[];
}

// ─── Tag ──────────────────────────────────────────────────────────────────────

export interface Tag {
  id: string;
  vaultId: string;
  name: string;
  color: string | null;
  createdAt: number;
}

export interface CreateTagInput {
  vaultId: string;
  name: string;
  color?: string;
}

export interface UpdateTagInput {
  name?: string;
  color?: string | null;
}

export interface NoteTagRow {
  noteId: string;
  tagId: string;
}

// ─── Fragment ─────────────────────────────────────────────────────────────────

export interface Fragment {
  id: string;
  noteId: string;
  vaultId: string;
  createdAt: number;
}

export interface FragmentLink {
  id: string;
  fromFragmentId: string;
  toNoteId: string | null;
  toFragmentId: string | null;
  vaultId: string;
  createdAt: number;
}

export interface FragmentAnnotation {
  tags: Tag[];
  links: FragmentLink[];
  backlinks: FragmentLink[];
}

export type FragmentAnnotationMap = Record<string, FragmentAnnotation>;

export interface CreateFragmentLinkInput {
  fromFragmentId: string;
  fromNoteId: string;
  vaultId: string;
  toNoteId?: string;
  toFragmentId?: string;
  toFragmentNoteId?: string;
}

// ─── Operation log ────────────────────────────────────────────────────────────

export type EntityType = 'note' | 'vault' | 'tag' | 'link' | 'fragment' | 'attachment';
export type OperationType = 'create' | 'update' | 'delete';

export interface OperationLogEntry {
  id: string;
  vaultId: string;
  entityType: EntityType;
  entityId: string;
  operation: OperationType;
  payloadJson: string;
  createdAt: number;
  syncedAt: number | null;
}

// ─── Module system ────────────────────────────────────────────────────────────

export interface CordModule {
  id: string;
  name: string;
  version: string;
  tier: 'free' | 'premium';
  requires?: string[];
}

/** The user's hand-editable config files in Cord's config directory. */
export type ConfigFileName = 'settings' | 'keybindings';

// ─── Theme library ────────────────────────────────────────────────────────────

/** A theme read from the theme library folder, its CSS already filtered. */
export interface LibraryTheme {
  id: string;
  label: string;
  description: string;
  author: string | null;
  /** The repo or .zip link it was imported from, for updating; null otherwise. */
  source: string | null;
  /** Its folder, or the loose .css file. */
  path: string;
  css: string;
  /** What the filter left out, and why. */
  dropped: string[];
  /** Lock-screen scenes the theme adds to the random pick. */
  scenes: LoginScene[];
}

/**
 * A lock-screen scene: GLSL that works out a brightness per dither cell. The
 * app supplies the canvas, timing and the dither marks; see
 * docs/theming/login-scenes.md.
 */
export interface LoginScene {
  /** Unique; a theme's scenes are `<theme id>/<file name>`. */
  id: string;
  name: string;
  /** GLSL defining `float scene(vec2 p, vec2 span)`. */
  source: string;
  /** Square halftone marks, or digits. */
  marks: 'square' | 'glyph';
  /** Redraws per second while animating, 1 to 8. */
  fps: number;
  /** Dither cell size in CSS pixels, 3 to 12. */
  cell: number;
}

export interface ThemeFileProblem {
  path: string;
  message: string;
}

export interface ThemeLibraryScan {
  /** The folder that was read. */
  dir: string;
  themes: LibraryTheme[];
  problems: ThemeFileProblem[];
}

export interface ThemeImportResult {
  imported: { id: string; label: string }[];
  problems: ThemeFileProblem[];
}

/** A scene file a theme lists, as cord-core read it off disk. */
export interface RawSceneFile {
  source?: string;
  error?: string;
}

/** One theme's files as cord-core read them; the renderer sanitizes these. */
export interface RawTheme {
  cssPath: string;
  folder: string | null;
  css: string;
  /** theme.json; {} when missing or broken. */
  manifest: Record<string, unknown>;
  /** Fonts and images the CSS refers to, by the reference as written, as data: URIs. */
  assets: Record<string, string>;
  /** The scene files theme.json lists, by the path as written. */
  sceneFiles: Record<string, RawSceneFile>;
}

export interface RawThemeScan {
  dir: string;
  themes: RawTheme[];
  problems: ThemeFileProblem[];
}

// ─── Active tags ──────────────────────────────────────────────────────────────

export type FieldType = 'text' | 'number' | 'checkbox' | 'select' | 'multi_select' | 'date';
export const FIELD_TYPES: readonly FieldType[] = ['text', 'number', 'checkbox', 'select', 'multi_select', 'date'];

export interface SelectOption {
  id: string;
  name: string;
  color: string | null;
}

export interface TagField {
  id: string;
  tagId: string;
  vaultId: string;
  name: string;
  type: FieldType;
  options: SelectOption[];
  sort: number;
  createdAt: number;
}

export interface CreateFieldInput {
  tagId: string;
  name: string;
  type: FieldType;
  options?: SelectOption[] | undefined;
}

export interface UpdateFieldInput {
  name?: string | undefined;
  type?: FieldType | undefined;
  options?: SelectOption[] | undefined;
  sort?: number | undefined;
}

export type TargetKind = 'note' | 'block';

export interface FieldValue {
  fieldId: string;
  targetId: string;
  targetKind: TargetKind;
  noteId: string;
  value: unknown;
}

export interface SetFieldValueInput {
  fieldId: string;
  targetId: string;
  targetKind: TargetKind;
  noteId: string;
  value: unknown;
}

export interface NoteFields {
  fields: TagField[];
  values: FieldValue[];
}

export type FilterOp = 'is' | 'isNot' | 'contains' | 'isEmpty' | 'isNotEmpty' | 'before' | 'after';

export interface ViewFilter {
  fieldId: string;
  op: FilterOp;
  value?: unknown;
}

/** `fieldId` is a field id, or `TITLE_COLUMN` for the title. */
export interface ViewSort {
  fieldId: string;
  dir: 'asc' | 'desc';
}

export interface ViewConfig {
  filters?: ViewFilter[] | undefined;
  sort?: ViewSort | null | undefined;
  /** Visible field ids in order; missing means every field. */
  columns?: string[] | undefined;
  /** The select field a board groups by. */
  groupBy?: string | null | undefined;
}

export type ViewKind = 'table' | 'board';

export interface TagView {
  id: string;
  tagId: string;
  vaultId: string;
  kind: ViewKind;
  config: ViewConfig;
  createdAt: number;
}

export interface UpdateViewInput {
  kind?: ViewKind | undefined;
  config?: ViewConfig | undefined;
}

export interface TagRow {
  kind: TargetKind;
  targetId: string;
  noteId: string;
  title: string;
  text: string | null;
  updatedAt: number;
  values: Record<string, unknown>;
}

// ─── Agents (MCP) ─────────────────────────────────────────────────────────────

export interface AgentsState {
  allow: boolean;
  edit: boolean;
  vaults: string[];
  hasToken: boolean;
  /** The local server's port while it runs. */
  port: number | null;
  /** When the server started (unix ms), while it runs. */
  since: number | null;
  /** This Cord executable, for the client config. */
  exe: string;
  /** The switch for the whole device. Off means no server for anyone. */
  deviceEnabled: boolean;
  /** Paused until this time (unix ms), or null. */
  pausedUntil: number | null;
  disabledTools: string[];
  blockedClients: string[];
}

export interface UpdateAgentsInput {
  allow: boolean;
  edit: boolean;
  vaults: string[];
  disabledTools?: string[];
}

/** A client with a live session. Sessions end after 5 minutes idle. */
export interface AgentClient {
  id: number;
  name: string;
  version: string;
  connectedAt: number;
  lastCall: number | null;
  calls: number;
}

export interface AgentActivity {
  at: number;
  tool: string;
  target: string | null;
  ok: boolean;
  error: string | null;
  /** The client's name; older entries have none. */
  client?: string | null;
  /** The note the call touched, when the target names one (or one of its blocks). */
  note: { id: string; title: string; vaultId: string; deleted: boolean } | null;
}

// ── Sync ─────────────────────────────────────────────────────────────────────

/** A sync server this user is connected to. The token never leaves Rust. */
export interface SyncServer {
  id: string;
  url: string;
  username: string;
  serverUserId: string | null;
  paused: boolean;
  lastSyncAt: number | null;
  createdAt: number;
}

export interface AddSyncServerInput {
  url: string;
  username: string;
  password: string;
  /** Needed for a new account; leave out to sign in to an existing one. */
  inviteCode?: string;
  deviceName: string;
}

/** A vault on the server this user may sync. */
export interface SyncServerVault {
  id: string;
  name: string;
  role: string;
  /** Already linked on this device. */
  linked: boolean;
}

export type SyncState = 'connecting' | 'connected' | 'offline' | 'paused' | 'signedOut' | 'updateNeeded';

/** One server's state; the full list also arrives as the `sync-status` event. */
export interface SyncStatus {
  id: string;
  state: SyncState;
  since: number | null;
  message: string | null;
}
