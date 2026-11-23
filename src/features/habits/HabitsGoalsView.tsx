import React, { useEffect, useState } from 'react';
import { Flame, Target } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { Tabs } from '../../components/ui';
import { HabitsTab } from './HabitsTab';
import { GoalsTab } from './GoalsTab';

type HabitsGoalsTab = 'habits' | 'goals';

export const HabitsGoalsView: React.FC = () => {
  const { navParams } = useApp();
  const [activeTab, setActiveTab] = useState<HabitsGoalsTab>(() =>
    navParams.tab === 'goals' ? 'goals' : 'habits',
  );

  useEffect(() => {
    if (navParams.tab === 'habits' || navParams.tab === 'goals') {
      setActiveTab(navParams.tab);
    }
  }, [navParams.tab]);

  return (
    <div className="max-w-6xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-ink tracking-tight">
            Habits & Goals
          </h1>
          <p className="text-xs text-muted mt-0.5">
            Daily consistency rituals paired with measurable quarterly outcomes.
          </p>
        </div>

        <Tabs
          variant="pill"
          size="sm"
          value={activeTab}
          onChange={(id) => setActiveTab(id as HabitsGoalsTab)}
          items={[
            {
              id: 'habits',
              label: 'Habits',
              icon: <Flame className="w-3.5 h-3.5" />,
            },
            {
              id: 'goals',
              label: 'Goals & OKRs',
              icon: <Target className="w-3.5 h-3.5" />,
            },
          ]}
        />
      </div>

      {activeTab === 'habits' ? <HabitsTab /> : <GoalsTab />}
    </div>
  );
};
