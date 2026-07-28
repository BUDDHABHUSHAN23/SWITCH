import { PushNotifyPayload } from "./types";

export interface PushTarget {
  deviceToken: string;
  fcmToken: string | null;
  platform: "ios" | "android" | null;
}

export interface PushProvider {
  send(target: PushTarget, payload: PushNotifyPayload): Promise<void>;
}

export class LogOnlyPushProvider implements PushProvider {
  async send(target: PushTarget, payload: PushNotifyPayload): Promise<void> {
    console.log(
      `[push] → ${target.deviceToken.slice(0, 8)}… (${target.platform ?? "unknown"}): ${payload.title} — ${payload.body}`,
    );
  }
}
