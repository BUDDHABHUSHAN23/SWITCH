import * as vscode from "vscode";
import * as https from "https";
import * as http from "http";
import { URL } from "url";
import { DeviceStore } from "./deviceStore";
import { snapshotWorkspace } from "./workspace";

interface PairInitResponse {
  code: string;
  qr: string;
  expiresIn: number;
}

export async function runPairFlow(
  store: DeviceStore,
  output: vscode.OutputChannel,
): Promise<void> {
  const cfg = vscode.workspace.getConfiguration("mobileVs");
  const relayUrl = cfg.get<string>("relayUrl", "");
  if (!relayUrl) {
    vscode.window.showErrorMessage(
      "Mobile VS: set mobileVs.relayUrl in settings before pairing.",
    );
    return;
  }
  const ws = await snapshotWorkspace();
  if (!ws) {
    vscode.window.showErrorMessage("Mobile VS: open a folder before pairing.");
    return;
  }

  const httpUrl = wsToHttp(relayUrl);
  let response: PairInitResponse;
  try {
    response = await postJson(`${httpUrl}/pair/init`, {
      fingerprint: ws.fingerprint,
      label: ws.info.name,
    });
  } catch (err) {
    vscode.window.showErrorMessage(
      `Mobile VS: pairing failed — ${(err as Error).message}`,
    );
    return;
  }

  output.appendLine(`[pair] code ${response.code} — expires in ${response.expiresIn}s`);

  const pick = await vscode.window.showInformationMessage(
    `Mobile VS pairing code: ${response.code}. Enter this in the phone app within ${Math.floor(response.expiresIn / 60)} minutes.`,
    "Copy code",
    "Show QR link",
  );
  if (pick === "Copy code") {
    await vscode.env.clipboard.writeText(response.code);
  } else if (pick === "Show QR link" && response.qr) {
    await vscode.env.openExternal(vscode.Uri.parse(response.qr));
  }

  // Extension polls for its own device token once the phone completes pairing.
  const token = await pollForToken(httpUrl, response.code);
  if (!token) return;
  await store.setToken(token);
  vscode.window.showInformationMessage("Mobile VS: phone paired.");
}

async function pollForToken(
  httpUrl: string,
  code: string,
): Promise<string | null> {
  const deadline = Date.now() + 5 * 60_000;
  while (Date.now() < deadline) {
    try {
      const res = await getJson<{ deviceToken?: string; pending?: boolean }>(
        `${httpUrl}/pair/status?code=${encodeURIComponent(code)}`,
      );
      if (res.deviceToken) return res.deviceToken;
    } catch {
      /* keep polling */
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  return null;
}

function wsToHttp(wsUrl: string): string {
  return wsUrl.replace(/^wss:/, "https:").replace(/^ws:/, "http:");
}

function request<T>(
  urlStr: string,
  method: "GET" | "POST",
  body: unknown,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const lib = u.protocol === "https:" ? https : http;
    const req = lib.request(
      {
        method,
        hostname: u.hostname,
        port: u.port || (u.protocol === "https:" ? 443 : 80),
        path: u.pathname + u.search,
        headers: {
          "content-type": "application/json",
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          if ((res.statusCode ?? 0) >= 400) {
            reject(new Error(`HTTP ${res.statusCode}: ${text}`));
            return;
          }
          try {
            resolve(text ? (JSON.parse(text) as T) : ({} as T));
          } catch (e) {
            reject(e);
          }
        });
      },
    );
    req.on("error", reject);
    if (body !== undefined) req.write(JSON.stringify(body));
    req.end();
  });
}

function postJson<T>(url: string, body: unknown): Promise<T> {
  return request<T>(url, "POST", body);
}

function getJson<T>(url: string): Promise<T> {
  return request<T>(url, "GET", undefined);
}
