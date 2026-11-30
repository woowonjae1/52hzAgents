'use client';

import { useId } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ACP_COMMAND_PRESETS, ACP_PERMISSION_MODES, type AcpPermissionMode } from '@/lib/agent-catalog';

export function AcpSetupFields({
  command, onCommandChange, permissionMode, onPermissionModeChange,
}: {
  command: string;
  onCommandChange: (value: string) => void;
  permissionMode: AcpPermissionMode;
  onPermissionModeChange: (value: AcpPermissionMode) => void;
}) {
  const id = useId();
  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <Label htmlFor={`${id}-command`}>ACP command</Label>
        <Input id={`${id}-command`} value={command} onChange={(event) => onCommandChange(event.target.value)}
          placeholder="opencode acp" spellCheck={false} autoComplete="off" className="font-mono" />
      </div>
      <div className="flex flex-wrap gap-1">
        {ACP_COMMAND_PRESETS.map((preset) => (
          <Button type="button" key={preset.command} size="sm" variant={command === preset.command ? 'secondary' : 'outline'}
            aria-pressed={command === preset.command} onClick={() => onCommandChange(preset.command)}>
            {preset.label}
          </Button>
        ))}
      </div>
      <details className="space-y-1">
        <summary className="cursor-pointer text-xs text-muted-foreground">
          Permissions · {ACP_PERMISSION_MODES.find((entry) => entry.value === permissionMode)?.label}
        </summary>
        <Select value={permissionMode} onValueChange={(value: AcpPermissionMode) => onPermissionModeChange(value)}>
          <SelectTrigger aria-label="Permission requests"><SelectValue /></SelectTrigger>
          <SelectContent>
            {ACP_PERMISSION_MODES.map((entry) => <SelectItem key={entry.value} value={entry.value}>{entry.label}</SelectItem>)}
          </SelectContent>
        </Select>
        <p className="text-xs text-muted-foreground">{ACP_PERMISSION_MODES.find((entry) => entry.value === permissionMode)?.hint}</p>
      </details>
    </div>
  );
}
