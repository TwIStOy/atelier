import type { Theme } from "@earendil-works/pi-coding-agent";
import { type Component, Container, type Input, Spacer, Text, truncateToWidth } from "@earendil-works/pi-tui";
import { formatAnswerScalar } from "../tool/format-answer.ts";
import type { QuestionAnswer, QuestionData } from "../tool/types.ts";
import type { MultiSelectView } from "./components/multi-select-view.ts";
import type { PreviewPane, PreviewPaneProps } from "./components/preview/preview-pane.ts";
import {
  type DialogState,
  HINT_PART_CANCEL,
  HINT_PART_CLEAR,
  HINT_PART_EDIT,
  HINT_PART_ENTER,
  HINT_PART_NAV,
  HINT_PART_NEW_LINE,
  HINT_PART_NOTES,
  HINT_PART_TAB,
  HINT_PART_TOGGLE,
  INCOMPLETE_WARNING_PREFIX,
  READY_PROMPT,
  REVIEW_HEADING,
} from "./dialog-text.ts";
import type { StatefulView } from "./stateful-view.ts";
import type { TabComponents } from "./tab-components.ts";

const NOTES_HEADER = "Notes:";

/**
 * Single-row, width-clipped chrome cell. The footer row count is invariant
 * (`QuestionTabStrategy.footerRowCount = 4`) — pi-tui's `Text` word-wraps when
 * the styled hint exceeds `width`, inflating that row count and desyncing the
 * `bodyHeight + footerRowCount` math in `DialogView.render`. Clipping with
 * `truncateToWidth` (ANSI-aware, matches `multi-select-view.ts` usage) keeps
 * the hint on one line; the collapse affordance falls off the right edge with
 * `…` on terminals too narrow to advertise it.
 */
class OneLineClippedText implements Component {
  private readonly text: string;
  private readonly paddingLeft: number;

  constructor(text: string, paddingLeft = 0) {
    this.text = text;
    this.paddingLeft = paddingLeft;
  }

  render(width: number): string[] {
    const pad = " ".repeat(this.paddingLeft);
    const avail = Math.max(0, width - this.paddingLeft);
    return [pad + truncateToWidth(this.text, avail, "…", false)];
  }

  invalidate(): void {}

  handleInput(_data: string): void {}
}

/**
 * Per-tab content provider. Pure functional — closes over construction-time
 * config; per-tick state threads through method args. The chrome wrapper
 * enforces height equality across tabs via `bodyHeight + footerRowCount`.
 */
export interface TabContentStrategy {
  /** Total RENDERED footer rows — MUST equal what `footerRows()` actually emits. Drives residual math. */
  readonly footerRowCount: number;

  /** Variable rows above the body, after top chrome (border + tabBar + Spacer). */
  headingRows(state: DialogState): Component[];

  /** Body Component placed at the body slot. */
  bodyComponent(state: DialogState): Component;

  /** Natural rendered height of `bodyComponent(state)` at given width. */
  bodyHeight(width: number, state: DialogState): number;

  /** Optional rows between body's trailing Spacer and the bottom border. */
  midRows(state: DialogState): Component[];

  /** Footer rows below the bottom border. Rendered row count MUST equal `footerRowCount`. */
  footerRows(state: DialogState): Component[];

  /** Row range of the focused item within the body's rendered output, or undefined if no interactive focus. */
  focusedItemRowRange(width: number, state: DialogState): [number, number] | undefined;
}

export interface QuestionTabStrategyConfig {
  theme: Theme;
  questions: readonly QuestionData[];
  getPreviewPane: () => StatefulView<PreviewPaneProps>;
  tabsByIndex: ReadonlyArray<TabComponents>;
  notesInput: Input;
  isMulti: boolean;
  getCurrentBodyHeight: (width: number) => number;
}

export class QuestionTabStrategy implements TabContentStrategy {
  /** Spacer(1) + Text(hint, 1) = 2 rendered rows. */
  readonly footerRowCount = 2;
  private readonly config: QuestionTabStrategyConfig;

  constructor(config: QuestionTabStrategyConfig) {
    this.config = config;
  }

  private headerBadgeRows(question: QuestionData | undefined): Component[] {
    if (!question?.header || question.header.length === 0) return [];
    return [new Text(this.config.theme.bg("selectedBg", ` ${question.header} `), 1, 0), new Spacer(1)];
  }

  headingRows(state: DialogState): Component[] {
    const out: Component[] = [];
    const question = this.config.questions[state.currentTab];
    // In multi-question mode the tab bar already shows the header; suppress the inline badge.
    if (!this.config.isMulti) out.push(...this.headerBadgeRows(question));
    if (question) {
      out.push(new Text(this.config.theme.bold(question.question), 1, 0));
      out.push(new Spacer(1));
    }
    return out;
  }

  private currentQuestionIsMultiSelect(state: DialogState): boolean {
    const question = this.config.questions[state.currentTab];
    return question?.multiSelect === true;
  }

  private multiSelectBody(state: DialogState): MultiSelectView | undefined {
    if (!this.currentQuestionIsMultiSelect(state)) return undefined;
    return this.config.tabsByIndex[state.currentTab]?.multiSelect;
  }

  bodyComponent(state: DialogState): Component {
    const mso = this.multiSelectBody(state);
    if (mso) return mso;
    return this.config.getPreviewPane();
  }

  bodyHeight(width: number, _state: DialogState): number {
    return this.config.getCurrentBodyHeight(width);
  }

  midRows(state: DialogState): Component[] {
    if (!state.notesVisible) return [];
    return [new Text(this.config.theme.fg("muted", NOTES_HEADER), 1, 0), this.config.notesInput, new Spacer(1)];
  }

  footerRows(state: DialogState): Component[] {
    const question = this.config.questions[state.currentTab];
    // OneLineClippedText (not pi-tui `Text`) — long hints would wrap and break the
    // strategy's `footerRowCount = 2` invariant. Clipping on narrow terminals drops
    // trailing parts with `…`.
    return [
      new Spacer(1),
      new OneLineClippedText(this.config.theme.fg("dim", buildHintText(question, this.config.isMulti, state)), 1),
    ];
  }

  focusedItemRowRange(width: number, state: DialogState): [number, number] | undefined {
    const mso = this.multiSelectBody(state);
    if (mso) return mso.focusedItemRowRange(width);
    return (this.config.getPreviewPane() as unknown as PreviewPane).focusedItemRowRange(width);
  }
}

export interface SubmitTabStrategyConfig {
  theme: Theme;
  questions: readonly QuestionData[];
  submitPicker: Component | undefined;
}

export class SubmitTabStrategy implements TabContentStrategy {
  /** Spacer(1) + Text(prompt, 1) + Spacer(1) + submitPicker(2) = 5 rendered rows. Fallback path lands at 5 via 2 trailing Spacer(1)s. */
  readonly footerRowCount = 5;
  private readonly config: SubmitTabStrategyConfig;

  constructor(config: SubmitTabStrategyConfig) {
    this.config = config;
  }

  headingRows(_state: DialogState): Component[] {
    return [new Text(this.config.theme.bold(this.config.theme.fg("accent", REVIEW_HEADING)), 1, 0), new Spacer(1)];
  }

  private static rowLabel(q: QuestionData, i: number): string {
    return q.header && q.header.length > 0 ? q.header : `Q${i + 1}`;
  }

  private addAnswerRow(c: Container, i: number, q: QuestionData, a: QuestionAnswer): void {
    const label = SubmitTabStrategy.rowLabel(q, i);
    const answerText = formatAnswerScalar(a);
    c.addChild(new Text(this.config.theme.fg("muted", ` ● ${label}`), 1, 0));
    c.addChild(new Text(`   ${this.config.theme.fg("muted", "→")} ${this.config.theme.fg("text", answerText)}`, 1, 0));
    if (a.notes && a.notes.length > 0) {
      c.addChild(new Text(this.config.theme.fg("dim", `     notes: ${a.notes}`), 1, 0));
    }
  }

  bodyComponent(state: DialogState): Component {
    const c = new Container();
    for (let i = 0; i < this.config.questions.length; i++) {
      const q = this.config.questions[i];
      const a = state.answers.get(i);
      if (!a) continue;
      this.addAnswerRow(c, i, q, a);
    }
    return c;
  }

  bodyHeight(width: number, state: DialogState): number {
    return this.bodyComponent(state).render(width).length;
  }

  midRows(_state: DialogState): Component[] {
    return [];
  }

  private missingAnswerLabels(state: DialogState): string[] {
    const missing: string[] = [];
    for (let i = 0; i < this.config.questions.length; i++) {
      const q = this.config.questions[i];
      if (state.answers.has(i)) continue;
      missing.push(SubmitTabStrategy.rowLabel(q, i));
    }
    return missing;
  }

  private completionPrompt(missing: readonly string[]): Component {
    const promptText =
      missing.length === 0
        ? this.config.theme.fg("muted", READY_PROMPT)
        : this.config.theme.fg("warning", `${INCOMPLETE_WARNING_PREFIX} ${missing.join(", ")}`);
    return new Text(promptText, 1, 0);
  }

  private pickerOrPadding(): Component[] {
    if (this.config.submitPicker) {
      return [this.config.submitPicker];
    }
    // Padding when the picker isn't wired — keeps rendered row count at footerRowCount=5.
    return [new Spacer(1), new Spacer(1)];
  }

  footerRows(state: DialogState): Component[] {
    return [
      new Spacer(1),
      this.completionPrompt(this.missingAnswerLabels(state)),
      new Spacer(1),
      ...this.pickerOrPadding(),
    ];
  }

  focusedItemRowRange(_width: number, _state: DialogState): [number, number] | undefined {
    return undefined;
  }
}

/**
 * Build the controls hint line. Order:
 *   Enter · ↑/↓ [· Ctrl+G edit] [· Space toggle] [· n notes] [· Tab switch] · Esc
 *   [· Shift+Enter newline] [· Ctrl+U clear]
 *
 * `HINT_SINGLE` / `HINT_MULTI` are the CORE prefix that must always render; trailing
 * parts may be clipped by `OneLineClippedText` on narrow terminals, so the multiline
 * editing hints sit after the cancel part to keep the core hints visible.
 */
function pushModeHintParts(parts: string[], question: QuestionData | undefined, state: DialogState): void {
  if (state.inputMode) parts.push(HINT_PART_EDIT);
  if (question?.multiSelect === true) parts.push(HINT_PART_TOGGLE);
}

function pushNotesHintPart(parts: string[], state: DialogState): void {
  if (!state.inputMode && !state.notesVisible) {
    parts.push(HINT_PART_NOTES);
  }
}

export function buildHintText(question: QuestionData | undefined, isMulti: boolean, state: DialogState): string {
  const parts: string[] = [HINT_PART_ENTER, HINT_PART_NAV];
  pushModeHintParts(parts, question, state);
  pushNotesHintPart(parts, state);
  if (isMulti) parts.push(HINT_PART_TAB);
  parts.push(HINT_PART_CANCEL);
  if (state.inputMode) {
    parts.push(HINT_PART_NEW_LINE, HINT_PART_CLEAR);
  }
  return parts.join(" · ");
}
