package handlers

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/woowonjae1/52hzAgents/workspace/backend/internal/db"
	"github.com/woowonjae1/52hzAgents/workspace/backend/internal/models"
)

func TestExplicitAssignmentRouting(t *testing.T) {
	ws, _ := setupRoutingDB(t, "dynamic", "")
	req := &SendEventRequest{Type: "workspace.message.posted", Source: "human:user", Target: "channel/general",
		Payload: map[string]interface{}{"content": "@codex-agent edit @claude-agent audit"}}
	send := func() error { return materializeEvent(ws.ID, req, time.Now().UnixMilli()) }
	if err := send(); err != nil {
		t.Fatal(err)
	}
	if targets := metadataStrings(req.Metadata, "target_agents"); len(targets) != 1 || targets[0] != "codex-agent" {
		t.Fatal(targets)
	}
	for _, second := range []string{"codex-agent", "missing", "claude-agent"} {
		req.Metadata = map[string]interface{}{"assignments": map[string]interface{}{"version": 1, "items": []map[string]string{
			{"agent": "codex-agent", "instruction": "edit"}, {"agent": second, "instruction": "audit"},
		}}}
		err := send()
		if second != "claude-agent" {
			if err != errAssignment {
				t.Fatalf("unexpected result for %s: %v", second, err)
			}
		} else if err != nil || strings.Join(metadataStrings(req.Metadata, "target_agents"), ",") != "codex-agent,claude-agent" {
			t.Fatal(err, req.Metadata)
		}
	}
}

func TestAssignmentQueueRetainsScopeUntilFinalReply(t *testing.T) {
	ws, ch, _ := setupTurnDB(t)
	record := models.EventRecord{ID: "split", NetworkID: ws.ID, Source: "human:user", Target: "channel/general",
		Type: "workspace.message.posted", Payload: []byte(`{"content":"full message"}`),
		Metadata: []byte(`{"task_id":"split","agent_models":{"second":"opencode/deepseek-v4.1-flash-free"},"agent_models_scope":"name","target_agents":["first","second"],"assignments":{"version":1,"context":"Login","items":[{"agent":"first","instruction":"implement"},{"agent":"second","instruction":"check"}]}}`)}
	if err := db.DB.Create(&record).Error; err != nil {
		t.Fatal(err)
	}
	prompt := targetedEvent(record, "first")["payload"].(map[string]interface{})["content"]
	if prompt != "Login\n\nimplement" {
		t.Fatal(prompt)
	}
	req := &SendEventRequest{Type: record.Type, Source: record.Source, Target: record.Target}
	if err := json.Unmarshal(record.Metadata, &req.Metadata); err != nil {
		t.Fatal(err)
	}
	recordTurnChanges(ws.ID, req, record.ID)
	for _, kind := range []string{"thinking", "status", "todos", "approval", "chat"} {
		msg := &SendEventRequest{Type: record.Type, Source: "agent:first", Target: record.Target, Payload: map[string]interface{}{"message_type": kind}}
		if kind == "approval" {
			msg.Payload["message_type"] = "chat"
			msg.Metadata = map[string]interface{}{"tool_approval_request": map[string]interface{}{"approval_id": "1"}}
		}
		recordTurnChanges(ws.ID, msg, kind)
		if kind != "chat" && latestTurn(t, ws.ID, "second").Status != "queued" {
			t.Fatal("premature wake", kind)
		}
		if msg.Metadata["task_id"] != "split" || msg.Metadata["turn_id"] == nil {
			t.Fatal(msg.Metadata)
		}
	}
	var wake models.EventRecord
	if err := db.DB.Where("network_id = ? AND source = ?", ws.ID, "system:orchestrator").First(&wake).Error; err != nil {
		t.Fatal(err)
	}
	var wakeMetadata map[string]interface{}
	if err := json.Unmarshal(wake.Metadata, &wakeMetadata); err != nil {
		t.Fatal(err)
	}
	models, _ := wakeMetadata["agent_models"].(map[string]interface{})
	if wakeMetadata["agent_models_scope"] != "name" || models["second"] != "opencode/deepseek-v4.1-flash-free" {
		t.Fatal(wakeMetadata)
	}
	content := eventResponse(wake)["payload"].(map[string]interface{})["content"].(string)
	if !strings.Contains(content, "Login\n\ncheck") || strings.Contains(content, "implement") || latestTurn(t, ws.ID, "second").ChannelID != ch.ID {
		t.Fatal(content)
	}
}
