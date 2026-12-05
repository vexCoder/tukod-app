import {PageTitle} from '@tukod/ui';
import {ScreenBar} from '@/components/layout/bar-slots';
import {PAGES, type SettingsPage} from '../utils/pages';
import {AboutPage} from './AboutPage';
import {AgentsPage} from './AgentsPage';
import {AppearancePage} from './AppearancePage';
import {FoldersPage} from './FoldersPage';

const SCREENS: Record<SettingsPage, () => React.JSX.Element> = {
  agents: AgentsPage,
  folders: FoldersPage,
  appearance: AppearancePage,
  about: AboutPage,
};

/**
 * A page of the app's settings, for every project (handover §8, look B):
 * its title and a faint note in the window bar, then the page, edge to edge.
 */
export function SettingsScreen({page}: {page: SettingsPage}) {
  const {title, note} = PAGES[page];
  const Page = SCREENS[page];
  return (
    <>
      <ScreenBar>
        <PageTitle title={title}>
          <span className="text-small text-faint">{note}</span>
        </PageTitle>
      </ScreenBar>
      <Page />
    </>
  );
}
