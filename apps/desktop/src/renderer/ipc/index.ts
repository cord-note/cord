// Typed wrapper around Tauri invoke().
// Mirrors the old window.cordAPI shape so CordDB components need minimal edits.
// Each method name maps 1:1 to a Rust command name in src-tauri/src/commands/.

import { invoke } from '@tauri-apps/api/core';
import type {
  Vault, CreateVaultInput, UpdateVaultInput,
  Note, NoteListItem, NoteKind, CreateNoteInput, UpdateNoteInput, NoteLinks, UnlinkedMention,
  Block, BlockRefTarget,
  Tag, CreateTagInput, UpdateTagInput, NoteTagRow,
  FragmentAnnotationMap, CreateFragmentLinkInput, FragmentLink,
  Attachment, CreateAttachmentInput,
  RegisterInput, LoginInput,
  AuthUser, LockScreenState, UnlockPinInput, PinUnlockResult, SetPinInput,
  ChangePasswordInput, IssueRecoveryKeyInput, RecoveryKeyResult, RecoverInput,
  ConfigFileName, ThemeLibraryScan, ThemeImportResult, RawThemeScan,
  TagField, CreateFieldInput, UpdateFieldInput, SetFieldValueInput, NoteFields,
  TagView, UpdateViewInput, TagRow,
  AgentsState, UpdateAgentsInput, AgentActivity, AgentClient,
  SyncServer, AddSyncServerInput, SyncServerVault, SyncStatus,
} from '@shared/types';
import { assembleLibrary } from '@shared/theming/assembleLibrary';

export const api = {
  vaults: {
    list:    ()                                    => invoke<Vault[]>('vaults_list'),
    create:  (data: CreateVaultInput)              => invoke<Vault>('vaults_create', { data }),
    update:  (id: string, data: UpdateVaultInput)  => invoke<Vault>('vaults_update', { id, data }),
    archive: (id: string)                          => invoke<void>('vaults_archive', { id }),
  },

  notes: {
    list:             (vaultId: string)                          => invoke<NoteListItem[]>('notes_list', { vaultId }),
    get:              (id: string)                               => invoke<Note | null>('notes_get', { id }),
    create:           (data: CreateNoteInput)                    => invoke<Note>('notes_create', { data }),
    update:           (id: string, data: UpdateNoteInput)        => invoke<Note>('notes_update', { id, data }),
    delete:           (id: string)                               => invoke<void>('notes_delete', { id }),
    restore:          (id: string)                               => invoke<Note>('notes_restore', { id }),
    listDeleted:      (vaultId: string)                          => invoke<NoteListItem[]>('notes_list_deleted', { vaultId }),
    getLinks:         (id: string)                               => invoke<NoteLinks>('notes_get_links', { id }),
    search:           (vaultId: string, query: string)           => invoke<NoteListItem[]>('notes_search', { vaultId, query }),
    permanentDelete:  (id: string)                               => invoke<void>('notes_permanent_delete', { id }),
    unlinkedMentions: (noteId: string, vaultId: string)          => invoke<UnlinkedMention[]>('notes_unlinked_mentions', { noteId, vaultId }),
    convert:          (id: string, kind: NoteKind)               => invoke<Note>('notes_convert', { id, kind }),
    /** The note's Yjs state; empty for a note with no body yet. */
    bodyState:        async (id: string)                         => new Uint8Array(await invoke<ArrayBuffer>('notes_body_state', { id })),
    /** Sends a Yjs update as raw bytes; returns the note with its body re-derived. */
    applyBodyUpdate:  (id: string, update: Uint8Array)           => invoke<Note>('notes_apply_body_update', update, { headers: { 'x-note-id': id } }),
  },

  fields: {
    list:       (tagId: string)                                => invoke<TagField[]>('tag_fields_list', { tagId }),
    create:     (data: CreateFieldInput)                       => invoke<TagField>('tag_fields_create', { data }),
    update:     (fieldId: string, data: UpdateFieldInput)      => invoke<TagField>('tag_fields_update', { fieldId, data }),
    delete:     (fieldId: string)                              => invoke<void>('tag_fields_delete', { fieldId }),
    setValue:   (data: SetFieldValueInput)                     => invoke<void>('field_values_set', { data }),
    clearValue: (fieldId: string, targetId: string)            => invoke<void>('field_values_clear', { fieldId, targetId }),
    forNote:    (noteId: string)                               => invoke<NoteFields>('field_values_for_note', { noteId }),
  },

  views: {
    page:   (tagId: string)                          => invoke<TagView>('tag_views_page', { tagId }),
    get:    (viewId: string)                         => invoke<TagView | null>('tag_views_get', { viewId }),
    create: (tagId: string)                          => invoke<TagView>('tag_views_create', { tagId }),
    update: (viewId: string, data: UpdateViewInput)  => invoke<TagView>('tag_views_update', { viewId, data }),
    delete: (viewId: string)                         => invoke<void>('tag_views_delete', { viewId }),
    rows:   (tagId: string)                          => invoke<TagRow[]>('tag_rows', { tagId }),
  },

  agents: {
    get:      ()                        => invoke<AgentsState>('agents_get'),
    update:   (data: UpdateAgentsInput) => invoke<AgentsState>('agents_update', { data }),
    newToken: ()                        => invoke<{ token: string }>('agents_new_token'),
    activity: ()                        => invoke<AgentActivity[]>('agents_activity'),
    clients:  ()                        => invoke<AgentClient[]>('agents_clients'),
    setDevice: (enabled: boolean)       => invoke<AgentsState>('agents_set_device', { data: { enabled } }),
    pause:    (minutes: number | null)  => invoke<AgentsState>('agents_pause', { data: { minutes } }),
    block:    (name: string, blocked: boolean) => invoke<AgentsState>('agents_block', { data: { name, blocked } }),
  },

  sync: {
    servers:      ()                                 => invoke<SyncServer[]>('sync_servers'),
    addServer:    (data: AddSyncServerInput)         => invoke<SyncServer>('sync_add_server', { data }),
    removeServer: (id: string)                       => invoke<null>('sync_remove_server', { data: { id } }),
    serverVaults: (id: string)                       => invoke<SyncServerVault[]>('sync_server_vaults', { data: { id } }),
    /** Returns how many changes were queued. */
    linkVault:    (id: string, vaultId: string)      => invoke<number>('sync_link_vault', { data: { id, vaultId } }),
    /** Returns how many changes were applied. */
    pullVault:    (id: string, vaultId: string)      => invoke<number>('sync_pull_vault', { data: { id, vaultId } }),
    unlinkVault:  (id: string, vaultId: string)      => invoke<null>('sync_unlink_vault', { data: { id, vaultId } }),
    now:          (id: string)                       => invoke<null>('sync_now', { data: { id } }),
    pause:        (id: string)                       => invoke<null>('sync_pause', { data: { id } }),
    resume:       (id: string)                       => invoke<null>('sync_resume', { data: { id } }),
    status:       ()                                 => invoke<SyncStatus[]>('sync_status'),
  },

  blocks: {
    listForNote: (noteId: string)   => invoke<Block[]>('blocks_list_for_note', { noteId }),
    resolveRef:  (blockId: string)  => invoke<BlockRefTarget | null>('blocks_resolve_ref', { blockId }),
    reproject:   (noteId: string)   => invoke<Block[]>('blocks_reproject', { noteId }),
  },

  tags: {
    list:        (vaultId: string)                => invoke<Tag[]>('tags_list', { vaultId }),
    create:      (data: CreateTagInput)           => invoke<Tag>('tags_create', { data }),
    update:      (tagId: string, data: UpdateTagInput) => invoke<Tag>('tags_update', { tagId, data }),
    delete:      (tagId: string)                  => invoke<void>('tags_delete', { tagId }),
    attach:      (noteId: string, tagId: string)  => invoke<void>('tags_attach', { noteId, tagId }),
    detach:      (noteId: string, tagId: string)  => invoke<void>('tags_detach', { noteId, tagId }),
    getForNote:  (noteId: string)                 => invoke<Tag[]>('tags_get_for_note', { noteId }),
    getNoteMap:  (vaultId: string)                => invoke<NoteTagRow[]>('tags_get_note_map', { vaultId }),
  },

  attachments: {
    create: (data: CreateAttachmentInput) => invoke<Attachment>('attachments_create', { data }),
  },

  fragments: {
    getForNote:  (noteId: string)                                                              => invoke<FragmentAnnotationMap>('fragments_get_for_note', { noteId }),
    attachTag:   (blockId: string, noteId: string, vaultId: string, tagId: string)            => invoke<void>('fragments_attach_tag', { blockId, noteId, vaultId, tagId }),
    detachTag:   (blockId: string, tagId: string)                                              => invoke<void>('fragments_detach_tag', { blockId, tagId }),
    createLink:  (data: CreateFragmentLinkInput)                                               => invoke<FragmentLink>('fragments_create_link', { data }),
    deleteLink:  (linkId: string)                                                              => invoke<void>('fragments_delete_link', { linkId }),
  },

  auth: {
    lockScreen:       ()                            => invoke<LockScreenState>('auth_lock_screen'),
    current:          ()                            => invoke<AuthUser | null>('auth_current'),
    register:         (data: RegisterInput)         => invoke<AuthUser>('auth_register', { data }),
    login:            (data: LoginInput)            => invoke<AuthUser>('auth_login', { data }),
    unlockPin:        (data: UnlockPinInput)        => invoke<PinUnlockResult>('auth_unlock_pin', { data }),
    setPin:           (data: SetPinInput)           => invoke<AuthUser>('auth_set_pin', { data }),
    verifyPassword:   (data: { password: string })  => invoke<{ ok: true }>('auth_verify_password', { data }),
    changePassword:   (data: ChangePasswordInput)   => invoke<{ ok: true }>('auth_change_password', { data }),
    issueRecoveryKey: (data: IssueRecoveryKeyInput) => invoke<RecoveryKeyResult>('auth_issue_recovery_key', { data }),
    recover:          (data: RecoverInput)          => invoke<AuthUser>('auth_recover', { data }),
    lock:             ()                            => invoke<{ ok: true }>('auth_lock'),
  },

  settings: {
    read:  (file: ConfigFileName)               => invoke<{ text: string | null }>('settings_read', { file }),
    write: (file: ConfigFileName, text: string) => invoke<{ ok: true }>('settings_write', { file, text }),
  },

  themes: {
    defaultDir: ()                             => invoke<{ dir: string }>('themes_default_dir'),
    /** `dir` is the library folder; '' means the default one. */
    /** cord-core reads the files; the CSS is filtered here (assembleLibrary). */
    scan:       async (dir: string): Promise<ThemeLibraryScan> => assembleLibrary(await invoke<RawThemeScan>('themes_scan', { dir })),
    import:     (source: string, dir: string)  => invoke<ThemeImportResult>('themes_import', { source, dir }),
    /** A GitHub, GitLab or Codeberg repo link, or an https .zip link. */
    importUrl:  (url: string, dir: string)     => invoke<ThemeImportResult>('themes_import_url', { url, dir }),
  },

  app: {
    /** False on a .deb, .rpm or AUR install, where the package manager owns updates. */
    updaterSupported: () => invoke<boolean>('app_updater_supported'),
  },
} as const;
