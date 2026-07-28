import * as vscode from "vscode";

const TOKEN_KEY = "mobileVs.deviceToken";
const DEVICES_KEY = "mobileVs.pairedDevices";

export interface PairedDevice {
  id: string;
  label: string;
  pairedAt: number;
}

export class DeviceStore {
  constructor(private readonly context: vscode.ExtensionContext) {}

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
