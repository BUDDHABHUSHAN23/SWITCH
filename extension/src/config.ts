import * as vscode from "vscode";

// Product name is being renamed Mobile VS → Switch. Config keys and command
// ids are dual-registered so existing users' settings and keybindings keep
// working. New code reads via getSwitchConfig(); it prefers `switch.*` and
// falls back to `mobileVs.*` when only the old key is set.

const NEW_SCOPE = "switch";
const OLD_SCOPE = "mobileVs";

export function getSwitchConfig<T>(key: string, fallback: T): T {
  const neu = vscode.workspace.getConfiguration(NEW_SCOPE);
  const inspected = neu.inspect<T>(key);
  const explicitlySet =
    inspected &&
    (inspected.globalValue !== undefined ||
      inspected.workspaceValue !== undefined ||
      inspected.workspaceFolderValue !== undefined);
  if (explicitlySet) {
    return neu.get<T>(key, fallback);
  }
  const old = vscode.workspace.getConfiguration(OLD_SCOPE);
  const oldInspected = old.inspect<T>(key);
  const oldExplicit =
    oldInspected &&
    (oldInspected.globalValue !== undefined ||
      oldInspected.workspaceValue !== undefined ||
      oldInspected.workspaceFolderValue !== undefined);
  if (oldExplicit) {
    return old.get<T>(key, fallback);
  }
  return neu.get<T>(key, fallback);
}
