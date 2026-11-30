import { BaseWorkspaceApi } from './api/base';
import { WorkspacesApi } from './api/workspaces';
import { EventsApi } from './api/events';
import { FilesApi, mapFileResponse, type FSEntry, type FSTreeResponse, type FSContentResponse } from './api/files';
import { AgentsApi } from './api/agents';
import { GitApi } from './api/git';

export { mapFileResponse };
export type { FSEntry, FSTreeResponse, FSContentResponse };

function applyMixins(derivedCtor: any, constructors: any[]) {
  constructors.forEach((baseCtor) => {
    Object.getOwnPropertyNames(baseCtor.prototype).forEach((name) => {
      if (name !== 'constructor') {
        Object.defineProperty(
          derivedCtor.prototype,
          name,
          Object.getOwnPropertyDescriptor(baseCtor.prototype, name) || Object.create(null)
        );
      }
    });
  });
}

export interface WorkspaceApi extends
  BaseWorkspaceApi,
  WorkspacesApi,
  EventsApi,
  FilesApi,
  AgentsApi,
  GitApi {}

export class WorkspaceApi extends BaseWorkspaceApi {}

applyMixins(WorkspaceApi, [
  WorkspacesApi,
  EventsApi,
  FilesApi,
  AgentsApi,
  GitApi,
]);

export const workspaceApi = new WorkspaceApi();
