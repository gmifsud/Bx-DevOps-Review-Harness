import { AppSettings } from '../../core/domain/settings';
import { readJsonObject, writeJsonObject } from './jsonFile';

const EMPTY: AppSettings = {
  organisationUrl: '',
  project: '',
  model: null,
  openAiCompatibleBaseUrl: '',
  allowedReviews: [],
};

export class SettingsStore {
  constructor(private file: string) {}

  read(): AppSettings {
    return { ...EMPTY, ...(readJsonObject(this.file) as Partial<AppSettings>) };
  }

  update(changes: Partial<AppSettings>): void {
    writeJsonObject(this.file, { ...this.read(), ...changes });
  }
}
