import { remote } from 'shared/net';
import type { SaveStatus } from 'shared/saves';
import { C, body, screen, tween, LAYER } from './style';

/**
 * A small note in the bottom-left corner saying how saving is going (launch phase 1): a brief
 * "Saving…" / "Progress saved", and a lasting warning when progress can't be saved this session.
 */
export function startSaveNote(): void {
  const canvas = screen('SaveNote', LAYER.saveNote);
  const label = body(canvas, {
    AnchorPoint: new Vector2(0, 1),
    Position: new UDim2(0, 16, 1, -12),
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
    if (s === 'saving') show('Saving…', C.creamDark, 4);
    else if (s === 'saved') show('Progress saved', C.creamDark, 2);
    else if (s === 'failed') show("Couldn't save just now. Trying again soon.", C.hay, 8);
    else if (s === 'unloaded') show("Couldn't load your progress. Rejoin to keep what you earn.", C.hay, undefined);
  });
}
