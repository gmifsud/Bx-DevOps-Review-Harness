import { ConfigError } from '../../core/domain/errors';
import { SecretKey } from '../../core/domain/settings';
import { readJsonObject, writeJsonObject } from './jsonFile';

export interface Encryptor {
  isAvailable(): boolean;
  encrypt(plain: string): Buffer;
  decrypt(data: Buffer): string;
}

/** Secrets on disk, encrypted by the operating system for this user. Main process only. */
export class SecretStore {
  constructor(private file: string, private encryptor: Encryptor) {}

  has(key: SecretKey): boolean {
    return key in this.load();
  }

  get(key: SecretKey): string | undefined {
    const stored = this.load()[key];
    if (stored === undefined) return undefined;
    try {
      return this.encryptor.decrypt(Buffer.from(stored, 'base64'));
    } catch {
      throw new ConfigError('A saved token or key can no longer be read on this PC. Please enter it again in Settings.');
    }
  }

  set(key: SecretKey, value: string): void {
    if (!this.encryptor.isAvailable()) {
      throw new ConfigError('This PC cannot encrypt secrets right now, so nothing was saved.');
    }
    writeJsonObject(this.file, { ...this.load(), [key]: this.encryptor.encrypt(value).toString('base64') });
  }

  remove(key: SecretKey): void {
    const { [key]: removed, ...rest } = this.load();
    if (removed !== undefined) writeJsonObject(this.file, rest);
  }

  /** Every secret that can be decrypted, for hiding them in messages. */
  readable(): string[] {
    try {
      return (Object.keys(this.load()) as SecretKey[]).flatMap((key) => {
        try {
          return [this.get(key)!];
        } catch {
          return [];
        }
      });
    } catch {
      return [];
    }
  }

  private load(): Partial<Record<SecretKey, string>> {
    return readJsonObject(this.file) as Partial<Record<SecretKey, string>>;
  }
}
