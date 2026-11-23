import React, { useEffect, useState } from 'react';
import {
  Bookmark as BookmarkIcon,
  Code2,
  FolderArchive,
  Table2,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { Tabs } from '../../components/ui';
import { CollectionsTab } from './CollectionsTab';
import { BookmarksTab } from './BookmarksTab';
import { SnippetsTab } from './SnippetsTab';
import { FilesTab } from './FilesTab';

type VaultTab = 'collections' | 'bookmarks' | 'snippets' | 'files';

const VALID_TABS: VaultTab[] = ['collections', 'bookmarks', 'snippets', 'files'];

export const DataVaultView: React.FC = () => {
  const { navParams } = useApp();

  const initialTab =
    typeof navParams.tab === 'string' &&
    VALID_TABS.includes(navParams.tab as VaultTab)
      ? (navParams.tab as VaultTab)
      : 'collections';

  const [activeTab, setActiveTab] = useState<VaultTab>(initialTab);

  useEffect(() => {
    if (
      typeof navParams.tab === 'string' &&
      VALID_TABS.includes(navParams.tab as VaultTab)
    ) {
      setActiveTab(navParams.tab as VaultTab);
    }
  }, [navParams]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-ink tracking-tight">
            Data Vault
          </h1>
          <p className="text-xs text-muted mt-0.5">
            Structured collections, curated bookmarks, reusable code snippets, and local file storage.
          </p>
        </div>
      </div>

      <Tabs
        variant="underline"
        value={activeTab}
        onChange={(id) => setActiveTab(id as VaultTab)}
        items={[
          {
            id: 'collections',
            label: 'Collections',
            icon: <Table2 className="w-4 h-4" />,
          },
          {
            id: 'bookmarks',
            label: 'Bookmarks',
            icon: <BookmarkIcon className="w-4 h-4" />,
          },
          {
            id: 'snippets',
            label: 'Snippets',
            icon: <Code2 className="w-4 h-4" />,
          },
          {
            id: 'files',
            label: 'Files',
            icon: <FolderArchive className="w-4 h-4" />,
          },
        ]}
      />

      <div>
        {activeTab === 'collections' && <CollectionsTab />}
        {activeTab === 'bookmarks' && <BookmarksTab />}
        {activeTab === 'snippets' && <SnippetsTab />}
        {activeTab === 'files' && <FilesTab />}
      </div>
    </div>
  );
};
