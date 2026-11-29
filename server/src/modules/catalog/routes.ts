import type { Deps } from '../../deps.ts';
import { send, type RouterLike } from '../../http/kit.ts';
import { ALL_ITEMS, DELUXE_TREE_LIMIT, FREE_TREE_LIMIT, MESSAGES_PER_PAGE, PLANS } from '../../../../shared/catalog.ts';
import { EMPTY_ACCESS, canUse, getAccess } from '../billing/service.ts';

export function registerCatalogRoutes(router: RouterLike, deps: Deps) {
  router.get('/catalog', async (req, res) => {
    const user = req.vg.user;
    const access = user ? await getAccess(deps.db, user._id, deps.clock.now()) : EMPTY_ACCESS;
    send(res, 200, {
      assetsBaseUrl: deps.config.assetsBaseUrl,
      items: ALL_ITEMS.map((item) => ({ ...item, usable: canUse(item, access), owned: Boolean(item.sku && access.items.includes(item.sku)) })),
      plans: PLANS.map((p) => ({ ...p, available: Boolean(deps.config.billing.products[p.id] && deps.dodo) })),
      limits: { freeTrees: FREE_TREE_LIMIT, deluxeTrees: DELUXE_TREE_LIMIT, messagesPerPage: MESSAGES_PER_PAGE },
    });
  });
}
