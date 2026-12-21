package models

import (
	"time"
)

// ---------------------------------------------------------------------------
// Core Event Store
// ---------------------------------------------------------------------------

type EventRecord struct {
	ID              string    `gorm:"primaryKey;type:text"`
	NetworkID       string    `gorm:"type:uuid;not null;index:idx_events_network_type;index:idx_events_network_target;index:idx_events_network_timestamp;index:uq_events_network_client_message,unique"`
	ClientMessageID *string   `gorm:"type:text;index:uq_events_network_client_message,unique"`
	Type            string    `gorm:"type:text;not null;index:idx_events_network_type"`
	Source          string    `gorm:"type:text;not null"`
	Target          string    `gorm:"type:text;not null;index:idx_events_network_target"`
	Payload         []byte    `gorm:"type:jsonb"`
	Metadata        []byte    `gorm:"type:jsonb;column:metadata"`
	Timestamp       int64     `gorm:"type:bigint;not null;index:idx_events_network_timestamp"`
	Visibility      string    `gorm:"type:text;default:channel"`
	CreatedAt       time.Time `gorm:"autoCreateTime"`
}

func (EventRecord) TableName() string {
	return "events"
}

// ---------------------------------------------------------------------------
// Workspaces & Channels
// ---------------------------------------------------------------------------

type Workspace struct {
	ID             string    `gorm:"primaryKey;type:uuid"`
	Slug           string    `gorm:"type:text;unique"`
	Name           string    `gorm:"type:text;not null"`
	CreatorEmail   *string   `gorm:"type:text"`
	PasswordHash   *string   `gorm:"type:text"`
	Settings       []byte    `gorm:"type:jsonb"`
	Status         string    `gorm:"type:text;default:active"`
	CreatedAt      time.Time `gorm:"autoCreateTime"`
	LastActivityAt time.Time `gorm:"autoCreateTime"`
}

func (Workspace) TableName() string {
	return "workspaces"
}

type WorkspaceMember struct {
	WorkspaceID      string     `gorm:"primaryKey;type:uuid" json:"workspace_id"`
	AgentName        string     `gorm:"primaryKey;type:text" json:"agent_name"`
	Role             string     `gorm:"type:text;default:member" json:"role"`
	AgentType        *string    `gorm:"type:text" json:"agent_type"`
	ServerHost       *string    `gorm:"type:text" json:"server_host"`
	WorkingDir       *string    `gorm:"type:text" json:"working_dir"`
	Description      *string    `gorm:"type:text" json:"description"`
	EnabledSkills    []byte     `gorm:"type:jsonb" json:"enabled_skills"`
	Status           string     `gorm:"type:text;default:offline" json:"status"`
	LastHeartbeat    *time.Time `gorm:"" json:"last_heartbeat"`
	JoinedAt         time.Time  `gorm:"autoCreateTime" json:"joined_at"`
	Autostart        bool       `gorm:"type:boolean;default:false" json:"autostart"`
	SessionID        *string    `gorm:"type:text" json:"session_id"`
	SessionStartedAt *time.Time `gorm:"" json:"session_started_at"`
}

func (WorkspaceMember) TableName() string {
	return "workspace_members"
}

type Channel struct {
	ID                       string    `gorm:"primaryKey;type:uuid" json:"id"`
	WorkspaceID              string    `gorm:"type:uuid;not null;index:uq_channels_ws_name,unique;index:idx_channels_workspace_status" json:"workspace_id"`
	Name                     string    `gorm:"type:text;not null;index:uq_channels_ws_name,unique" json:"name"`
	Title                    *string   `gorm:"type:text" json:"title"`
	TitleManuallySet         bool      `gorm:"type:boolean;default:false" json:"title_manually_set"`
	CreatedBy                *string   `gorm:"type:text" json:"created_by"`
	MasterAgent              *string   `gorm:"type:text" json:"master_agent"`
	ResumeFrom               *string   `gorm:"type:text" json:"resume_from"`
	OrchestrationMode        string    `gorm:"type:text;default:dynamic" json:"orchestration_mode"`
	OrchestrationInstruction *string   `gorm:"type:text" json:"orchestration_instruction"`
	Status                   string    `gorm:"type:text;default:active;index:idx_channels_workspace_status;index:idx_channels_status_last_event" json:"status"`
	Starred                  bool      `gorm:"type:boolean;default:false" json:"starred"`
	LastEventAt              *int64    `gorm:"type:bigint;index:idx_channels_status_last_event" json:"last_event_at"`
	WorkingDir               *string   `gorm:"type:text" json:"working_dir"`
	VerificationCmd          *string   `gorm:"type:text" json:"verification_cmd"`
	ReviewAgent              *string   `gorm:"type:text" json:"review_agent"`
	CreatedAt                time.Time `gorm:"autoCreateTime" json:"created_at"`
}

func (Channel) TableName() string {
	return "channels"
}

type ChannelMember struct {
	ChannelID string `gorm:"primaryKey;type:uuid"`
	AgentName string `gorm:"primaryKey;type:text"`
}

func (ChannelMember) TableName() string {
	return "channel_members"
}

// ---------------------------------------------------------------------------
// File Storage
// ---------------------------------------------------------------------------

type FileRecord struct {
	ID          string    `gorm:"primaryKey;type:text" json:"id"`
	WorkspaceID string    `gorm:"type:uuid;not null;index:idx_files_workspace_status" json:"workspace_id"`
	Filename    string    `gorm:"type:text;not null" json:"filename"`
	ContentType string    `gorm:"type:text;not null;default:application/octet-stream" json:"content_type"`
	Size        int       `gorm:"type:integer;not null" json:"size"`
	StorageKey  string    `gorm:"type:text;not null" json:"storage_key"`
	UploadedBy  string    `gorm:"type:text;not null" json:"uploaded_by"`
	ChannelName *string   `gorm:"type:text" json:"channel_name"`
	Status      string    `gorm:"type:text;not null;default:active;index:idx_files_workspace_status" json:"status"`
	CreatedAt   time.Time `gorm:"autoCreateTime" json:"created_at"`
}

func (FileRecord) TableName() string {
	return "files"
}

// ---------------------------------------------------------------------------
// Agent Runtime, Turns, Logs, Usage & Approvals
// ---------------------------------------------------------------------------

type AgentRuntimeRecord struct {
	WorkspaceID   string    `gorm:"primaryKey;type:uuid" json:"workspace_id"`
	AgentName     string    `gorm:"primaryKey;type:text" json:"agent_name"`
	SessionID     string    `gorm:"type:text;not null" json:"session_id"`
	ProcessStatus string    `gorm:"type:text;not null" json:"process_status"`
	HealthStatus  string    `gorm:"type:text;not null" json:"health_status"`
	PID           *int      `gorm:"type:integer" json:"pid"`
	RestartCount  int       `gorm:"type:integer;not null;default:0" json:"restart_count"`
	LastError     *string   `gorm:"type:text" json:"last_error"`
	UpdatedAt     time.Time `gorm:"autoUpdateTime" json:"updated_at"`
}

func (AgentRuntimeRecord) TableName() string {
	return "agent_runtimes"
}

type AgentLogRecord struct {
	ID          string    `gorm:"primaryKey;type:text" json:"id"`
	WorkspaceID string    `gorm:"type:uuid;not null;index:idx_agent_logs_workspace_agent_created" json:"workspace_id"`
	AgentName   string    `gorm:"type:text;not null;index:idx_agent_logs_workspace_agent_created" json:"agent_name"`
	Level       string    `gorm:"type:text;not null;default:info" json:"level"`
	Message     string    `gorm:"type:text;not null" json:"message"`
	CreatedAt   time.Time `gorm:"autoCreateTime;index:idx_agent_logs_workspace_agent_created" json:"created_at"`
}

func (AgentLogRecord) TableName() string {
	return "agent_logs"
}

type AgentUsageRecord struct {
	WorkspaceID           string    `gorm:"primaryKey;type:uuid" json:"workspace_id"`
	AgentName             string    `gorm:"primaryKey;type:text" json:"agent_name"`
	SessionUsedPercent    int       `gorm:"type:integer;not null;default:0" json:"session_used_percent"`
	SessionResetsAt       *string   `gorm:"type:text" json:"session_resets_at"`
	WeekUsedPercent       int       `gorm:"type:integer;not null;default:0" json:"week_used_percent"`
	WeekResetsAt          *string   `gorm:"type:text" json:"week_resets_at"`
	Last24hSummary        *string   `gorm:"type:text" json:"last_24h_summary"`
	Last7dSummary         *string   `gorm:"type:text" json:"last_7d_summary"`
	CurrentModel          *string   `gorm:"type:text" json:"current_model"`
	AvailableModels       *string   `gorm:"type:text" json:"available_models"`
	CurrentEffort         *string   `gorm:"type:text" json:"current_effort"`
	AvailableEfforts      *string   `gorm:"type:text" json:"available_efforts"`
	RawText               *string   `gorm:"type:text" json:"raw_text"`
	TotalPromptTokens     int64     `gorm:"type:bigint;not null;default:0" json:"total_prompt_tokens"`
	TotalCompletionTokens int64     `gorm:"type:bigint;not null;default:0" json:"total_completion_tokens"`
	TotalTokens           int64     `gorm:"type:bigint;not null;default:0" json:"total_tokens"`
	LastPromptTokens      int64     `gorm:"type:bigint;not null;default:0" json:"last_prompt_tokens"`
	ContextWindowSize     int       `gorm:"type:integer;not null;default:0" json:"context_window_size"`
	UpdatedAt             time.Time `gorm:"autoUpdateTime" json:"updated_at"`
}

func (AgentUsageRecord) TableName() string {
	return "agent_usages"
}

const (
	AgentTurnIdle    = "idle"
	AgentTurnRunning = "running"
	AgentTurnError   = "error"
)

type AgentTurnState struct {
	WorkspaceID string     `gorm:"type:uuid;not null;uniqueIndex:idx_agent_turn_key" json:"workspace_id"`
	AgentName   string     `gorm:"type:text;not null;uniqueIndex:idx_agent_turn_key" json:"agent_name"`
	ChannelName string     `gorm:"type:text;not null;uniqueIndex:idx_agent_turn_key" json:"channel_name"`
	State       string     `gorm:"type:text;not null;default:idle;index" json:"state"`
	Error       string     `gorm:"type:text;not null;default:''" json:"error"`
	StartedAt   *time.Time `json:"started_at,omitempty"`
	EndedAt     *time.Time `json:"ended_at,omitempty"`
	UpdatedAt   time.Time  `json:"updated_at"`
}

func (AgentTurnState) TableName() string {
	return "agent_turns"
}

type AgentApprovalRecord struct {
	ID          string     `gorm:"primaryKey;type:text" json:"id"`
	WorkspaceID string     `gorm:"type:uuid;not null;index:idx_agent_approvals_workspace_status" json:"workspace_id"`
	AgentName   string     `gorm:"type:text;not null;index:idx_agent_approvals_workspace_status" json:"agent_name"`
	RequestedBy string     `gorm:"type:text;not null" json:"requested_by"`
	Action      string     `gorm:"type:text;not null" json:"action"`
	Details     []byte     `gorm:"type:jsonb" json:"details"`
	Status      string     `gorm:"type:text;not null;default:pending;index:idx_agent_approvals_workspace_status" json:"status"`
	ResolvedBy  *string    `gorm:"type:text" json:"resolved_by"`
	ResolvedAt  *time.Time `gorm:"" json:"resolved_at"`
	ExpiresAt   *time.Time `gorm:"index" json:"expires_at,omitempty"`
	CreatedAt   time.Time  `gorm:"autoCreateTime" json:"created_at"`
}

func (AgentApprovalRecord) TableName() string {
	return "agent_approvals"
}

// ---------------------------------------------------------------------------
// Cloud Agent Configs & Local Identities
// ---------------------------------------------------------------------------

type CloudAgentConfig struct {
	ID           string    `gorm:"primaryKey;type:text" json:"id"`
	WorkspaceID  string    `gorm:"type:uuid;not null;index:idx_cloud_agent_workspace;uniqueIndex:uq_cloud_agent_workspace_name" json:"workspace_id"`
	AgentName    string    `gorm:"type:text;not null;uniqueIndex:uq_cloud_agent_workspace_name" json:"agent_name"`
	Provider     string    `gorm:"type:text;not null" json:"provider"`
	Model        string    `gorm:"type:text;not null" json:"model"`
	Category     string    `gorm:"type:text;not null;default:chat" json:"category"`
	APIKey       string    `gorm:"type:text;not null" json:"api_key"`
	BaseURL      *string   `gorm:"type:text" json:"base_url"`
	SystemPrompt *string   `gorm:"type:text" json:"system_prompt"`
	MaxTokens    *int      `gorm:"type:integer" json:"max_tokens"`
	Status       string    `gorm:"type:text;not null;default:active" json:"status"`
	CreatedAt    time.Time `gorm:"autoCreateTime" json:"created_at"`
}

func (CloudAgentConfig) TableName() string {
	return "cloud_agent_configs"
}

type Agent struct {
	AgentName   string    `gorm:"primaryKey;type:text"`
	DisplayName *string   `gorm:"type:text"`
	AgentType   *string   `gorm:"type:text"`
	CreatedAt   time.Time `gorm:"autoCreateTime"`
}

func (Agent) TableName() string {
	return "agents"
}

// ---------------------------------------------------------------------------
// Agent Turn Change Attribution
// ---------------------------------------------------------------------------

type AgentTurnChange struct {
	ID             string `gorm:"primaryKey;type:uuid" json:"id"`
	WorkspaceID    string `gorm:"type:uuid;not null;index:idx_turn_changes_ws" json:"workspace_id"`
	ChannelID      string `gorm:"type:uuid;not null;index:idx_turn_changes_channel" json:"channel_id"`
	ChannelName    string `gorm:"type:text;not null" json:"channel_name"`
	AgentName      string `gorm:"type:text;not null;index:idx_turn_changes_agent" json:"agent_name"`
	TaskID         string `gorm:"type:text;not null;index:idx_turn_changes_task" json:"task_id"`
	TriggerEventID string `gorm:"type:text" json:"trigger_event_id"`
	WorkingDir     string `gorm:"type:text;not null" json:"working_dir"`
	Status         string `gorm:"type:text;not null;default:open" json:"status"`
	Reason         string `gorm:"type:text" json:"reason,omitempty"`
	Contended      bool   `gorm:"type:boolean;default:false" json:"contended"`
	ContendedBy    []byte `gorm:"type:jsonb" json:"-"`
	BaseCommit     string `gorm:"type:text" json:"base_commit"`
	Baseline       []byte `gorm:"type:jsonb" json:"-"`
	BaselineVerify []byte `gorm:"type:jsonb" json:"-"`
	ResultSnapshot []byte `gorm:"type:jsonb" json:"-"`
	Changes        []byte `gorm:"type:jsonb" json:"-"`
	Additions      int    `gorm:"type:integer;not null;default:0" json:"additions"`
	Deletions      int    `gorm:"type:integer;not null;default:0" json:"deletions"`
	FileCount      int    `gorm:"type:integer;not null;default:0" json:"file_count"`
	StartedAt      int64  `gorm:"type:bigint;not null;index:idx_turn_changes_started" json:"started_at"`
	FinishedAt     *int64 `gorm:"type:bigint" json:"finished_at,omitempty"`
}

func (AgentTurnChange) TableName() string {
	return "agent_turn_changes"
}
