import { MarketplaceService, Players, RunService } from '@rbxts/services';
import { PASSES, packById, type PassKey } from 'shared/store';
import type { ProfileApi } from './events';

/**
 * The store (launch phase 8, items 168 to 174): passes and cosmetic packs, all in shared/store.ts.
 *
 * Passes are checked with Roblox when a player joins and when they buy one, and published as
 * player attributes (SeasonPass, VIP), so nothing about them needs saving: Roblox remembers who
 * owns a pass, which also restores it if a save is ever lost.
 *
 * Packs are developer products, granted in ProcessReceipt: the items are added, the receipt id
 * recorded in the profile, and Roblox is told the purchase went through only once that profile
 * has saved. If the save fails, Roblox asks again later, and the recorded receipt stops the same
 * purchase being granted twice.
 */
export function startStore(api: ProfileApi): void {
  const studio = RunService.IsStudio();

  const setPass = (p: Player, key: PassKey, owned: boolean) => {
    p.SetAttribute(key === 'seasonPass' ? 'SeasonPass' : 'VIP', owned);
    const prof = api.get(p);
    if (prof && owned && key === 'seasonPass') api.claimPremium(p, prof);
    api.push(p);
  };

  const checkPasses = (p: Player) => {
    for (const pass of PASSES) {
      if (pass.id === 0) continue;
      const [ok, owned] = pcall(() => MarketplaceService.UserOwnsGamePassAsync(p.UserId as unknown as User, pass.id));
      if (ok && owned === true) setPass(p, pass.key, true);
    }
  };
  // After the profile has loaded, so the Golden Road can be given.
  const watch = (p: Player) =>
    task.spawn(() => {
      for (let i = 0; i < 60 && p.Parent && !api.get(p); i++) task.wait(0.5);
      if (p.Parent) checkPasses(p);
    });
  Players.PlayerAdded.Connect(watch);
  for (const p of Players.GetPlayers()) watch(p);

  MarketplaceService.PromptGamePassPurchaseFinished.Connect((p, id, bought) => {
    const pass = PASSES.find((x) => x.id === id && x.id !== 0);
    if (pass && bought) setPass(p, pass.key, true);
  });

  /** Save, waiting out a save already running. True once this profile is safely stored. */
  const saved = (p: Player): boolean => {
    if (studio) return true;
    for (let i = 0; i < 20; i++) {
      if (api.save(p)) return true;
      task.wait(0.5);
      if (!p.Parent) return false;
    }
    return false;
  };

  MarketplaceService.ProcessReceipt = (receipt) => {
    const p = Players.GetPlayerByUserId(receipt.PlayerId);
    const prof = p && api.get(p);
    const pack = packById(receipt.ProductId);
    // Not here, not loaded yet, or not something we sell: Roblox will ask again.
    if (!p || !prof || !pack) return Enum.ProductPurchaseDecision.NotProcessedYet;
    if (!prof.receipts.includes(receipt.PurchaseId)) {
      const added = api.give(p, prof, pack.items);
      prof.receipts.push(receipt.PurchaseId);
      while (prof.receipts.size() > api.receiptsKept) prof.receipts.remove(0);
      api.reward(p, 'pack', pack.name, added);
      api.push(p);
    }
    return saved(p) ? Enum.ProductPurchaseDecision.PurchaseGranted : Enum.ProductPurchaseDecision.NotProcessedYet;
  };
}
