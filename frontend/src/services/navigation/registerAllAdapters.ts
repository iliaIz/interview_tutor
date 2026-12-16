/**
 * registerAllAdapters.ts
 * Single eager registration entry point for all Spec 71 URL navigation adapters.
 */

import { urlNavigationCoordinator, type UrlNavigationCoordinator } from '../urlNavigationSync';
import { registerPracticeUrlAdapter } from './practiceUrlAdapter';
import { registerTheoryUrlAdapter } from './theoryUrlAdapter';
import { registerArenasUrlAdapters } from './arenasUrlAdapter';
import { registerStudiosUrlAdapters } from './studiosUrlAdapter';

export function registerAllNavigationAdapters(
  coordinator: UrlNavigationCoordinator<any> = urlNavigationCoordinator
): () => void {
  const unregs = [
    registerPracticeUrlAdapter(coordinator),
    registerTheoryUrlAdapter(coordinator),
    registerArenasUrlAdapters(coordinator),
    registerStudiosUrlAdapters(coordinator)
  ];
  return () => {
    for (const unreg of unregs) unreg();
  };
}
