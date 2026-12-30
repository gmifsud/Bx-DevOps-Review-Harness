import { DevOpsProject } from '../../../core/domain/settings';
import { NetworkError } from '../../../core/domain/errors';
import { IProjectProvider } from '../../../core/ports/IProjectProvider';
import { AzureDevOpsSignIn, connect, isSignInRefusal, signInRefused } from './signIn';

const PAGE_SIZE = 100;

type ReadPage = (top: number, skip: number) => Promise<{ id?: string; name?: string }[]>;

export class AzureDevOpsProjects implements IProjectProvider {
  constructor(private readPage: ReadPage) {}

  static connectedTo(orgUrl: string, signIn: AzureDevOpsSignIn): AzureDevOpsProjects {
    return new AzureDevOpsProjects(async (top, skip) => {
      const api = await (await connect(orgUrl, signIn)).getCoreApi();
      return api.getProjects(undefined, top, skip);
    });
  }

  async listProjects(): Promise<DevOpsProject[]> {
    const projects: DevOpsProject[] = [];
    for (;;) {
      const page = await this.read(projects.length);
      projects.push(...page.map((p) => ({ id: p.id ?? '', name: p.name ?? '' })));
      if (page.length < PAGE_SIZE) break;
    }
    return projects.sort((a, b) => a.name.localeCompare(b.name));
  }

  private async read(skip: number) {
    let page;
    try {
      page = await this.readPage(PAGE_SIZE, skip);
    } catch (e: any) {
      if (e?.code === 'CONFIG_ERROR') throw e;
      if (isSignInRefusal(e)) throw signInRefused();
      throw new NetworkError(`Failed to read projects: ${e.message}`);
    }
    if (!page) throw signInRefused();
    return page;
  }
}
