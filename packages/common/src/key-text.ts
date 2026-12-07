import {
  keyText as importedKeyText,
  type KeybindingHints,
  ToolExecutionComponent,
} from "@earendil-works/pi-coding-agent";
import { getGlobalState } from "./global-state.ts";

type KeyText = KeybindingHints["keyText"];

type RenderContextHost = {
  getRenderContext?: () => { keyText?: KeyText };
};

interface HostKeyTextState {
  hostKeyText: KeyText | undefined;
}

const HOST_KEY_TEXT_STATE_KEY = "htwang-contrib-common:host-key-text";

function hostKeyTextState(): HostKeyTextState {
  return getGlobalState(HOST_KEY_TEXT_STATE_KEY, () => ({ hostKeyText: undefined }));
}

export function captureHostKeyText(): void {
  const host = ToolExecutionComponent.prototype as unknown as RenderContextHost;
  hostKeyTextState().hostKeyText = host.getRenderContext?.().keyText;
}

export function keyText(keybinding: Parameters<KeyText>[0]): string {
  return (hostKeyTextState().hostKeyText ?? importedKeyText)(keybinding);
}
