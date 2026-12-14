import { remote } from 'shared/net';
import type { SaveStatus } from 'shared/saves';
import { C, body, screen, tween, LAYER } from './style';

/**
 * A small note in the top-left corner saying how saving is going (launch phase 1): a brief
 * "Saving…" / "Progress saved", and a lasting warning when progress can't be saved this session.
 */
export function startSaveNote(): void {
  const canvas = screen('SaveNote', LAYER.saveNote);
  const label = body(canvas, {
    // Top left, under the menu buttons, clear of the health ring (UI audit E30).
    Position: UDim2.fromOffset(16, 58),
    Size: UDim2.fromOffset(420, 20),
    TextXAlignment: Enum.TextXAlignment.Left,
    TextColor3: C.cream,
    TextTransparency: 1,
    TextStrokeTransparency: 1,
    Text: '',
  });
  let shownAt = 0;
  const show = (text: string, color: Color3, seconds: number | undefined) => {
    label.Text = text;
    label.TextColor3 = color;
    label.TextTransparency = 0;
    label.TextStrokeTransparency = 0.5;
    const at = os.clock();
    shownAt = at;
    if (seconds !== undefined)
      task.delay(seconds, () => {
        if (shownAt !== at) return;
        tween(label, new TweenInfo(0.6), { TextTransparency: 1, TextStrokeTransparency: 1 });
      });
  };
  remote('SaveStatus').OnClientEvent.Connect((status: unknown) => {
    const s = status as SaveStatus;
    if (s === 'saving') show('Saving…', C.muted, 4);
    else if (s === 'saved') show('Progress saved', C.muted, 2);
    // Say plainly that nothing is lost yet (UX audit R2): it's held here and tried again.
    else if (s === 'failed') show("Couldn't save just now. Your progress is safe on this server and saves again in a moment.", C.hay, 10);
    else if (s === 'unloaded') show("Couldn't load your progress. Rejoin to keep what you earn.", C.hay, undefined);
  });
}
