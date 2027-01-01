import { resetTimes, type ProfileView } from 'shared/cosmetics';
import { remote } from 'shared/net';
import { drawIcon } from './draw';
import { glyphIcon, type GlyphId } from './icons';
import { bar, tooltip } from './kit';
import { C, TYPE, body, button, corner, make, plate, stroke, title, phoneMenus } from './style';

/** Today's and this week's challenges, in the Locker. */

/** "in 5h 12m" / "in 3 days" until an os.time. */
export function timeTo(t: number): string {
  const s = math.max(0, t - os.time());
  if (s >= 86400 * 2) return `in ${math.floor(s / 86400)} days`;
  const h = math.floor(s / 3600);
  return h > 0 ? `in ${h}h ${math.floor((s % 3600) / 60)}m` : `in ${math.max(1, math.floor(s / 60))}m`;
}

/** The reset as this player's own clock shows it (launch phase 8, item 22). */
function localTime(t: number, withDay: boolean): string {
  const d = DateTime.fromUnixTimestamp(t);
  return withDay ? d.FormatLocalTime('dddd LT', 'en-us') : d.FormatLocalTime('LT', 'en-us');
}

export function challengeList(page: Frame, v: ProfileView): void {
  // They slide up and down on a phone, where only three fit at once.
  const ph = phoneMenus();
  const parent = ph
    ? make('ScrollingFrame', { BackgroundTransparency: 1, BorderSizePixel: 0, Size: UDim2.fromScale(1, 1), CanvasSize: UDim2.fromOffset(0, 0), AutomaticCanvasSize: Enum.AutomaticSize.Y, ScrollBarThickness: 6, ScrollBarImageColor3: C.hay }, page)
    : page;
  const resets = resetTimes(os.time());
  // Each section's reset time on a clock chip beside its heading (UI audit C50).
  const clockChip = (text: string, x: number, y: number) => {
    const chip = make('Frame', { BackgroundColor3: C.pill, BorderSizePixel: 0, Position: UDim2.fromOffset(x, y), Size: UDim2.fromOffset(0, 26), AutomaticSize: Enum.AutomaticSize.X }, parent);
    corner(chip, 13);
    stroke(chip, C.hay, 1.5, 0.5);
    make('UIPadding', { PaddingLeft: new UDim(0, 30), PaddingRight: new UDim(0, 12) }, chip);
    const ic = drawIcon(chip, 'clock', 16, C.hay);
    ic.Position = new UDim2(0, -15, 0.5, 0);
    body(chip, { Text: text, AutomaticSize: Enum.AutomaticSize.X, Size: UDim2.fromOffset(0, 26), TextScaled: !ph, TextSize: TYPE.small + (ph ? 1 : 0), TextColor3: C.light });
  };
  title(parent, { Text: "TODAY'S CHALLENGES", TextXAlignment: Enum.TextXAlignment.Left, Size: UDim2.fromOffset(ph ? 250 : 330, ph ? 26 : 30), Position: UDim2.fromOffset(4, 0), TextColor3: C.hay });
  clockChip(`New ones at ${localTime(resets.daily, false)} (${timeTo(resets.daily)})`, ph ? 270 : 340, 2);
  // Close to the reset with some unfinished: say so (UX audit P11).
  const hoursLeft = (resets.daily - os.time()) / 3600;
  const unfinished = v.challenges.filter((c) => !c.done).size();
  const swapped = v.profile.rerollDay === v.profile.day;
  body(parent, {
    Text: hoursLeft <= 3 && unfinished > 0
      ? `Under ${math.ceil(hoursLeft)}h left: finish ${unfinished === 1 ? 'the last one' : `these ${unfinished}`} before new ones arrive!`
      : `Each gives XP towards your level and the season road.${swapped ? '' : ' Not keen on one? SWAP it, once a day.'}`,
    TextXAlignment: Enum.TextXAlignment.Left, Size: UDim2.fromOffset(ph ? 690 : 900, 20), Position: UDim2.fromOffset(4, 34), TextColor3: hoursLeft <= 3 && unfinished > 0 ? C.hay : C.muted,
  });
  // A picture for each kind of challenge, so the rows aren't all the same (UI audit C49).
  const glyphFor = (text: string): GlyphId => {
    const t = text.lower();
    if (t.find('knock')[0] !== undefined) return 'crackedEgg';
    if (t.find('stink')[0] !== undefined) return 'egg';
    if (t.find('win')[0] !== undefined) return 'crown';
    if (t.find('fly')[0] !== undefined || t.find('jet')[0] !== undefined) return 'jetpack';
    if (t.find('assist')[0] !== undefined || t.find('heal')[0] !== undefined) return 'heart';
    if (t.find('objective')[0] !== undefined || t.find('flag')[0] !== undefined) return 'flag';
    if (t.find('play')[0] !== undefined || t.find('match')[0] !== undefined) return 'clock';
    return 'egg';
  };
  const row = (c: ProfileView['challenges'][number], y: number, daily = false) => {
    // Gold while under way, green once done (UI audit C48).
    const t = plate(parent, { Size: new UDim2(1, -20, 0, 70), Position: UDim2.fromOffset(10, y) }, c.done ? C.reward : C.hay);
    const ic = glyphIcon(glyphFor(c.text), 48, t, c.done ? C.reward : C.hay);
    // Done shows as a tick too, not by colour alone (UI audit A26).
    if (c.done) {
      const tick = make('Frame', { BackgroundColor3: C.good, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0.5), Position: new UDim2(1, -4, 1, -4), Size: UDim2.fromOffset(22, 22), ZIndex: ic.ZIndex + 3 }, ic);
      corner(tick, 11);
      stroke(tick, C.dark, 1.5);
      drawIcon(tick, 'check', 14, C.light, C.good);
    }
    ic.Position = UDim2.fromOffset(22, 11);
    title(t, { Text: c.text, TextXAlignment: Enum.TextXAlignment.Left, TextColor3: C.light, TextStrokeTransparency: 1, Size: new UDim2(1, ph ? -278 : -440, 0, c.where !== undefined ? 22 : 28), Position: UDim2.fromOffset(84, c.where !== undefined ? 4 : 6) });
    // Where it can be done, when that's not everywhere (UX audit P10).
    if (c.where !== undefined) {
      body(t, { Text: c.where, TextXAlignment: Enum.TextXAlignment.Left, TextColor3: C.muted, TextSize: 14, TextScaled: false, TextTruncate: Enum.TextTruncate.AtEnd, Size: new UDim2(1, ph ? -278 : -440, 0, 16), Position: UDim2.fromOffset(84, 26) });
      tooltip(t, c.where);
    }
    // One swap a day for a challenge you don't fancy (UX audit P9).
    if (daily && !c.done && !swapped) {
      const swap = button(t, { Text: 'SWAP', AnchorPoint: new Vector2(1, 0), Position: ph ? new UDim2(1, -102, 0, 3) : new UDim2(1, -232, 0, 8), Size: UDim2.fromOffset(84, ph ? 36 : 28), TextScaled: false, TextSize: 15 }, C.secondary);
      tooltip(swap, 'Trade this one for a different challenge. You get one swap a day.');
      swap.Activated.Connect(() => remote('Reroll').FireServer(c.id));
    }
    // A track you can see even at nothing done (UI audit B5).
    bar(t, { Size: new UDim2(1, -334, 0, 14), Position: UDim2.fromOffset(84, 44) }, c.done ? C.reward : C.hay, c.progress / math.max(c.goal, 1));
    body(t, { Text: c.done ? 'Done!' : `${math.floor(c.progress)} / ${c.goal}`, Size: UDim2.fromOffset(120, 22), AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -104, 0, 40), TextColor3: C.cream });
    // What it pays, as a picture with its number, at the end of the row (AAA audit 9.14).
    const prize = make('Frame', { BackgroundColor3: c.done ? C.reward : C.hay, BorderSizePixel: 0, AnchorPoint: new Vector2(1, 0.5), Position: new UDim2(1, -14, 0.5, 0), Size: UDim2.fromOffset(78, 56) }, t);
    corner(prize, 10);
    make('UIGradient', { Color: new ColorSequence(new Color3(1, 1, 1), Color3.fromRGB(200, 170, 120)), Rotation: 90 }, prize);
    stroke(prize, C.dark, 2, 0.3);
    const coin = drawIcon(prize, c.done ? 'check' : 'favourite', 24, C.dark, C.hay);
    coin.Position = new UDim2(0.5, 0, 0, 17);
    title(prize, { Text: `+${c.xp} XP`, AnchorPoint: new Vector2(0.5, 1), Position: new UDim2(0.5, 0, 1, -4), Size: UDim2.fromOffset(72, 20), TextScaled: false, TextSize: 16, TextColor3: C.dark, TextStrokeTransparency: 1 });
  };
  v.challenges.forEach((c, i) => row(c, 64 + i * 78, true));
  // This week's (item 23): bigger goals for anyone who can't play every day.
  const wy = 64 + v.challenges.size() * 78 + 6;
  title(parent, { Text: "THIS WEEK'S CHALLENGES", TextXAlignment: Enum.TextXAlignment.Left, Size: UDim2.fromOffset(ph ? 270 : 330, 28), Position: UDim2.fromOffset(4, wy), TextColor3: C.hay });
  clockChip(`New ones ${localTime(resets.weekly, true)} (${timeTo(resets.weekly)})`, ph ? 290 : 340, wy + 1);
  (v.weekly ?? []).forEach((c, i) => row(c, wy + 36 + i * 78));
}

