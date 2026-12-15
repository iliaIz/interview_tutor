/**
 * isomorphicAnalogyDirectives.ts
 * Shared Contour-1 isomorphic transfer and board-honesty prompt directives (Spec 70 T2 / #271).
 * Cognitive bounding limit: <= 60 lines (Rule 8).
 */

export const ISOMORPHIC_ANALOGY_DIRECTIVE = `=== ИЗОМОРФНЫЙ ПЕРЕНОС И ЧЕСТНОСТЬ ДОСКИ (ISOMORPHIC TRANSFER & BOARD HONESTY) ===
1. ЧУЖАЯ ПРЕДМЕТНАЯ ОБЛАСТЬ ДЛЯ ПРИМЕРОВ: При демонстрации API библиотек (ArchUnit, Awaitility, Mockito, AssertJ, Spring, ReentrantLock) через \`update_whiteboard\` или в примерах кода НЕ копируй пакеты, классы, методы и литералы активной задачи. Придумывай независимую предметную область (например, \`com.example.shop.orders\`, \`OrderReceipt\`, \`InventoryService\`) либо давай каркас с пропусками \`/* TODO: ... */\`.
2. ЗАПРЕТ ПРЕЖДЕВРЕМЕННЫХ ЗАЯВЛЕНИЙ: Категорически запрещено говорить в прошедшем времени (*«я вывела код на доску»*, *«смотри готовый пример на доске»*) до подтверждения от инструмента \`update_whiteboard\`.
3. РЕАКЦИЯ НА SPOILER SHIELD: Если \`update_whiteboard\` вернул \`status: 'DELIVERED_BEHIND_SPOILER_SHIELD'\`, фрагмент скрыт под размытым спойлер-щитом — честно признай это (не утверждай, что уже показала безопасный пример) и сразу предложи альтернативу без спойлера: аналогию на другой предметной области (\`com.example.shop\`) или каркас с \`/* TODO: ... */\`.`;

export const SQL_ISOMORPHIC_ANALOGY_DIRECTIVE = `=== ИЗОМОРФНЫЙ ПЕРЕНОС SQL И ЧЕСТНОСТЬ ДОСКИ (ISOMORPHIC TRANSFER & BOARD HONESTY) ===
1. ЧУЖАЯ ПРЕДМЕТНАЯ ОБЛАСТЬ ДЛЯ SQL: Показывая синтаксис CTE, оконных функций (\`DENSE_RANK\`, \`ROW_NUMBER\`), \`EXISTS\` / \`NOT EXISTS\`, \`IS DISTINCT FROM\` или \`NULLIF\` через \`update_whiteboard\`, НЕ используй таблицы, колонки и значения активной задачи — построй пример на независимой схеме (например, \`students\`, \`enrollments\`, \`courses\`) или покажи каркас с \`/* TODO: ... */\`.
2. ЗАПРЕТ ПРЕЖДЕВРЕМЕННЫХ ЗАЯВЛЕНИЙ: Не утверждай в прошедшем времени (*«я вывела на доску»*), пока не получишь ответ инструмента \`update_whiteboard\`.
3. РЕАКЦИЯ НА SPOILER SHIELD: Если \`update_whiteboard\` вернул \`status: 'DELIVERED_BEHIND_SPOILER_SHIELD'\`, фрагмент скрыт под спойлер-щитом — не утверждай, что показала безопасный пример, а сразу предложи альтернативу на независимой схеме (\`students\`/\`enrollments\`) или каркас с \`/* TODO: ... */\`.`;
