export const PRODUCT_NAME = 'Workbench';

const legacyDefaultNames = new Set(['52hz', '52hzAgents', '52hzAgent Studio']);

export function workspaceDisplayName(name?: string | null): string {
  return !name || legacyDefaultNames.has(name) ? PRODUCT_NAME : name;
}
