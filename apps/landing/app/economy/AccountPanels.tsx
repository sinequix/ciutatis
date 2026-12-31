import { useEffect, useMemo } from "react";
import { ArrowRight } from "lucide-react";
import { routePath, type Locale } from "../../lib/routes";
import { Dialog } from "./Dialog";
import { MyPanels } from "./MyPanels";
import { MyShares } from "./MyShares";
import { MySubscription } from "./MySubscription";
import { SHELF_KEY, unsavedIn } from "./saved";
import { SAVING } from "./saved-api";
import { SAVED_COPY } from "./saved-copy";
import { readKey, usePanelList } from "./usePanelList";
import { viewSearch } from "./views";

/**
 * "Mis paneles" in the account page. It is a chunk of its own, so the rest of the site does not load
 * the panel's code. While `leaving`, it asks before the session is closed when this browser has edits
 * that are not in the account, and answers right away when it has none.
 */
export default function AccountPanels({
  locale,
  owner,
  leaving,
  onReady,
  onLeave,
  onStay,
  onOtherPerson,
}: {
  locale: Locale;
  owner: string;
  leaving: boolean;
  /** This chunk is here, so it can be asked before leaving. */
  onReady: () => void;
  onLeave: () => void;
  onStay: () => void;
  /** The session is another person's by now. The account page asks who is here, and draws theirs. */
  onOtherPerson: () => void;
}) {
  const t = SAVED_COPY[locale];
  const panels = usePanelList(owner, { onOtherPerson });
  const { refresh, list, gone } = panels;

  useEffect(() => {
    onReady();
    if (SAVING) void refresh();
  }, [refresh, onReady]);

  // Read again when the list changes: deleting a panel takes its edits away, and undoing it brings them back.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const unsaved = useMemo(() => new Set(unsavedIn(readKey(SHELF_KEY), owner).map((item) => item.id)), [owner, list, gone, leaving]);

  // A build without the routes draws nothing here, so it cannot ask: leaving goes on.
  const asks = SAVING && leaving && unsaved.size > 0;
  useEffect(() => {
    if (leaving && !asks) onLeave();
  }, [leaving, asks, onLeave]);

  if (!SAVING) return null;
  const economy = routePath(locale, "economy");
  return (
    <section>
      {/* Above the panels: somebody who comes back from paying looks for this first. It draws nothing on a site that does not charge. */}
      <div className="mb-8 empty:hidden">
        <MySubscription key={owner} person={owner} locale={locale} onOtherPerson={onOtherPerson} />
      </div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-serif text-lg font-medium text-[var(--ink)]">{t.myPanels}</h2>
        <a className="ghost-button" href={economy}>
          {t.goToPanel}
          <ArrowRight className="h-4 w-4" />
        </a>
      </div>
      <MyPanels locale={locale} panels={panels} unsaved={unsaved} href={(id) => `${economy}${viewSearch("", null, locale, id)}`} />
      <div className="mt-8">
        <MyShares key={owner} person={owner} locale={locale} onOtherPerson={onOtherPerson} />
      </div>
      {asks ? (
        <Dialog title={t.signOutTitle} closeLabel={t.close} onClose={onStay}>
          <p className="text-sm leading-relaxed">{t.signOutBody(unsaved.size)}</p>
          <footer className="mt-4 flex flex-wrap justify-end gap-2">
            <button type="button" className="ghost-button !px-4 !py-2" onClick={onLeave}>
              {t.signOutAnyway}
            </button>
            <button type="button" className="hero-button-solid !px-4 !py-2" onClick={onStay}>
              {t.cancel}
            </button>
          </footer>
        </Dialog>
      ) : null}
    </section>
  );
}
