import * as vscode from "vscode";

// Storage keys were `mobileVs.*` before the Switch rename. On first activation
// after upgrade we copy the legacy values into the new keys so paired users
// don't have to re-pair. The old keys are then cleared.
const TOKEN_KEY = "switch.deviceToken";
const DEVICES_KEY = "switch.pairedDevices";
const LEGACY_TOKEN_KEY = "mobileVs.deviceToken";
const LEGACY_DEVICES_KEY = "mobileVs.pairedDevices";
const MIGRATION_FLAG = "switch.migratedFromMobileVs";

export interface PairedDevice {
  id: string;
  label: string;
  pairedAt: number;
}

export class DeviceStore {
  constructor(private readonly context: vscode.ExtensionContext) {}

  async migrateFromLegacyKeys(output?: vscode.OutputChannel): Promise<void> {
    if (this.context.globalState.get<boolean>(MIGRATION_FLAG)) return;
    const legacyToken = await this.context.secrets.get(LEGACY_TOKEN_KEY);
    if (legacyToken && !(await this.context.secrets.get(TOKEN_KEY))) {
      await this.context.secrets.store(TOKEN_KEY, legacyToken);
      await this.context.secrets.delete(LEGACY_TOKEN_KEY);
      output?.appendLine("[migration] moved device token to switch.*");
    }
    const legacyDevices = this.context.globalState.get<PairedDevice[]>(
      LEGACY_DEVICES_KEY,
    );
    const currentDevices = this.context.globalState.get<PairedDevice[]>(DEVICES_KEY);
    if (legacyDevices && legacyDevices.length > 0 && (!currentDevices || currentDevices.length === 0)) {
      await this.context.globalState.update(DEVICES_KEY, legacyDevices);
      await this.context.globalState.update(LEGACY_DEVICES_KEY, undefined);
      output?.appendLine(`[migration] moved ${legacyDevices.length} paired device(s) to switch.*`);
    }
    await this.context.globalState.update(MIGRATION_FLAG, true);
  }

  async getToken(): Promise<string | undefined> {
    return this.context.secrets.get(TOKEN_KEY);
  }

  async setToken(token: string): Promise<void> {
    await this.context.secrets.store(TOKEN_KEY, token);
  }

  async clearToken(): Promise<void> {
    await this.context.secrets.delete(TOKEN_KEY);
  }

  getDevices(): PairedDevice[] {
    return this.context.globalState.get<PairedDevice[]>(DEVICES_KEY, []);
  }

  async addDevice(d: PairedDevice): Promise<void> {
    const list = this.getDevices().filter((x) => x.id !== d.id);
    list.push(d);
    await this.context.globalState.update(DEVICES_KEY, list);
  }

  async removeDevice(id: string): Promise<void> {
    const list = this.getDevices().filter((x) => x.id !== id);
    await this.context.globalState.update(DEVICES_KEY, list);
  }
}
