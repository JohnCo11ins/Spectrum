import { DataStoreService, HttpService, RunService, Workspace } from '@rbxts/services';
import { mergeTally, newTally, type BalanceTally } from 'shared/balance';

/**
 * Keeps the balance log (shared/balance.ts): combat.ts counts into `tally` during a match, and
 * at the end the match is added to that day's total for the mode in the "Balance" data store
 * (key "YYYY-MM-DD_modeId"), so the first month's weekly balance review has real numbers.
 * Studio play-tests only print the match, as saves do, unless Workspace attribute DevSaves is set.
 *
 * Read a day in Studio's command bar (Game Settings > Security > Studio access to API services):
 *   print(game:GetService("DataStoreService"):GetDataStore("Balance"):GetAsync("2027-01-08_team_4v4"))
 */
const STORE = 'Balance';

export class BalanceLog {
  tally: BalanceTally = newTally();

  /** A match of `mode` finished: add it to today's total and start counting afresh. */
  finish(mode: string): void {
    const match = this.tally;
    this.tally = newTally();
    match.matches = 1;
    const useStore = !RunService.IsStudio() || Workspace.GetAttribute('DevSaves') === true;
    if (!useStore) {
      print(`[balance] ${mode}: ${HttpService.JSONEncode(match)}`);
      return;
    }
    const day = os.date('!%Y-%m-%d');
    task.spawn(() => {
      const [ok, err] = pcall(() =>
        DataStoreService.GetDataStore(STORE).UpdateAsync(`${day}_${mode}`, (old: unknown) => {
          const prev = typeIs(old, 'table') ? (old as BalanceTally) : newTally();
          return $tuple(mergeTally(prev, match));
        }),
      );
      if (!ok) warn(`[balance] could not save: ${err}`);
    });
  }
}
