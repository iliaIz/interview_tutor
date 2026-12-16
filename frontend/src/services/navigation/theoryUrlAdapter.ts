/**
 * theoryUrlAdapter.ts
 * Spec 71 TabNavigationAdapter for the Knowledge Base (TopicSelector, QuestionExplorer, StudyDeck, ExamQuiz).
 */

import type { NavigationQuerySnapshot, TheoryNavParams } from '../catalogNavigationCodec';
import type { AppState } from '../../store/useAppStore';
import {
  urlNavigationCoordinator,
  type TabNavigationAdapter,
  type UrlNavigationCoordinator
} from '../urlNavigationSync';

export type TheoryView = 'topics' | 'questions' | 'study' | 'quiz';

export const THEORY_TOPICS_CATALOG_KEY = 'theory:topics';

export function getTheoryQuestionsCatalogKey(topicId: string): string {
  return `theory:questions:${topicId}`;
}

export interface TheoryAdapterStore {
  currentStudioTab?: string;
  currentView?: TheoryView;
  selectedTopicId?: string | null;
  selectedTopicName?: string | null;
  catalogStates?: Record<
    string,
    {
      filters?: Record<string, any>;
      collapsedSections?: Record<string, boolean>;
      selectedId?: string | null;
    }
  >;
  swrCaches?: Record<string, { items?: any[] }>;
  setCatalogFilters?: (catalogKey: string, partialFilters: Record<string, any>) => void;
  setCatalogSelectedId?: (catalogKey: string, selectedId: string | null) => void;
  setView?: (view: TheoryView) => void;
  setSelectedTopic?: (topicId: string, name: string) => void;
}

const VALID_VIEWS = new Set<TheoryView>(['topics', 'questions', 'study', 'quiz']);
const VALID_MODES = new Set<'domains' | 'grid'>(['domains', 'grid']);
const VALID_STATUSES = new Set<NonNullable<TheoryNavParams['status']>>(['all', 'completed', 'uncompleted']);

function resolveCachedTopicName(store: TheoryAdapterStore, topicId: string): string {
  const cachedItems = store?.swrCaches?.[THEORY_TOPICS_CATALOG_KEY]?.items;
  if (Array.isArray(cachedItems)) {
    const match = cachedItems.find((item: any) => item && item.id === topicId);
    if (match && typeof match.name === 'string' && match.name.trim().length > 0) {
      return match.name;
    }
  }
  if (store?.selectedTopicId === topicId && typeof store?.selectedTopicName === 'string' && store.selectedTopicName.trim()) {
    return store.selectedTopicName;
  }
  return topicId;
}

export const theoryUrlAdapter: TabNavigationAdapter<TheoryAdapterStore> = {
  encode(state) {
    const view: TheoryView = state?.currentView && VALID_VIEWS.has(state.currentView) ? state.currentView : 'topics';
    const topic = view !== 'topics' && state?.selectedTopicId ? state.selectedTopicId : undefined;

    const topicsFilters = state?.catalogStates?.[THEORY_TOPICS_CATALOG_KEY]?.filters ?? {};
    const domain = typeof topicsFilters.domain === 'string' && topicsFilters.domain.trim()
      ? topicsFilters.domain
      : undefined;
    const mode: TheoryNavParams['mode'] = VALID_MODES.has(topicsFilters.mode) ? topicsFilters.mode : undefined;

    const qKey = topic ? getTheoryQuestionsCatalogKey(topic) : null;
    const qFilters = view === 'questions' && qKey ? (state?.catalogStates?.[qKey]?.filters ?? {}) : {};
    const status: TheoryNavParams['status'] =
      view === 'questions' && VALID_STATUSES.has(qFilters.status) ? qFilters.status : undefined;

    const rawQ = view === 'topics' ? topicsFilters.q : view === 'questions' ? qFilters.q : undefined;
    const q = typeof rawQ === 'string' && rawQ.trim().length > 0 ? rawQ : undefined;

    return {
      tab: 'theory',
      theory: {
        view,
        topic,
        domain,
        mode,
        status,
        q
      }
    };
  },

  apply(snapshot: NavigationQuerySnapshot, store: TheoryAdapterStore) {
    const t = snapshot.theory;
    const view: TheoryView = t?.view && VALID_VIEWS.has(t.view) ? t.view : 'topics';
    const topic = view !== 'topics' ? (t?.topic ?? store?.selectedTopicId ?? null) : null;

    if (snapshot.tab === 'theory' || t) {
      const topicsPatch: Record<string, any> = {
        domain: t?.domain ?? 'all',
        mode: t?.mode && VALID_MODES.has(t.mode) ? t.mode : 'domains'
      };
      if (view === 'topics') {
        topicsPatch.q = t?.q ?? '';
      }
      store?.setCatalogFilters?.(THEORY_TOPICS_CATALOG_KEY, topicsPatch);

      if (view === 'questions' && topic) {
        const qKey = getTheoryQuestionsCatalogKey(topic);
        const existingStatus = store?.catalogStates?.[qKey]?.filters?.status;
        const nextStatus = t?.status ?? (existingStatus === 'mastered' ? 'mastered' : 'all');
        store?.setCatalogFilters?.(qKey, {
          status: nextStatus,
          q: t?.q ?? ''
        });
      }
    }

    if (view !== 'topics' && topic) {
      const topicName = resolveCachedTopicName(store, topic);
      if (store?.selectedTopicId !== topic || store?.selectedTopicName !== topicName) {
        store?.setSelectedTopic?.(topic, topicName);
      }
    }

    if (store?.currentView !== view) {
      store?.setView?.(view);
    }
  }
};

export function registerTheoryUrlAdapter<TStore extends TheoryAdapterStore = AppState>(
  coordinator: UrlNavigationCoordinator<TStore> = urlNavigationCoordinator as unknown as UrlNavigationCoordinator<TStore>
): () => void {
  return coordinator.registerTabNavigationAdapter(
    'theory',
    theoryUrlAdapter as unknown as TabNavigationAdapter<TStore>
  );
}

registerTheoryUrlAdapter();
