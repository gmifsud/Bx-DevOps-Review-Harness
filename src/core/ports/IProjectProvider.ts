import { DevOpsProject } from '../domain/settings';

export interface IProjectProvider {
  listProjects(): Promise<DevOpsProject[]>;
}
