package models

import (
	"encoding/json"
	"testing"
	"time"
)

func assertJSONKeys(t *testing.T, value interface{}, requiredKeys ...string) {
	t.Helper()
	encoded, err := json.Marshal(value)
	if err != nil {
		t.Fatalf("marshal JSON: %v", err)
	}
	var decoded map[string]interface{}
	if err := json.Unmarshal(encoded, &decoded); err != nil {
		t.Fatalf("unmarshal JSON: %v", err)
	}
	for _, key := range requiredKeys {
		if _, ok := decoded[key]; !ok {
			t.Errorf("missing JSON key %q in %s", key, encoded)
		}
	}
	if _, hasPascalCaseID := decoded["ID"]; hasPascalCaseID {
		t.Errorf("response must not expose PascalCase ID in %s", encoded)
	}
}

func TestWorkspaceResponseModelsUseSnakeCaseJSON(t *testing.T) {
	now := time.Now().UTC()
	assertJSONKeys(t, FileRecord{ID: "file-1", WorkspaceID: "workspace-1", Filename: "report.md", ContentType: "text/markdown", Size: 12, StorageKey: "files/report.md", UploadedBy: "agent", Status: "active", CreatedAt: now}, "id", "workspace_id", "content_type", "storage_key", "uploaded_by", "created_at")
	assertJSONKeys(t, Channel{ID: "channel-1", WorkspaceID: "workspace-1", Name: "general", Status: "active", CreatedAt: now}, "id", "workspace_id", "orchestration_mode", "last_event_at", "created_at")
	assertJSONKeys(t, AgentRuntimeRecord{WorkspaceID: "workspace-1", AgentName: "agent", SessionID: "session", ProcessStatus: "running", HealthStatus: "healthy", UpdatedAt: now}, "workspace_id", "agent_name", "process_status", "health_status", "restart_count", "updated_at")
	assertJSONKeys(t, AgentApprovalRecord{ID: "approval-1", WorkspaceID: "workspace-1", AgentName: "agent", RequestedBy: "agent", Action: "shell.execute", Status: "pending", CreatedAt: now}, "id", "workspace_id", "agent_name", "requested_by", "resolved_by", "created_at")
	assertJSONKeys(t, AgentTurnState{WorkspaceID: "workspace-1", AgentName: "agent", ChannelName: "general", State: AgentTurnIdle, UpdatedAt: now}, "workspace_id", "agent_name", "channel_name", "state", "updated_at")
}
