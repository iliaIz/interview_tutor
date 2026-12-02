import React from 'react';
import { CodeViewer } from '../CodeViewer';

interface SqlSchemaViewerProps {
  schemaSql: string;
  seedSql: string;
}

export const SqlSchemaViewer: React.FC<SqlSchemaViewerProps> = ({ schemaSql, seedSql }) => {
  return (
    <div className="space-y-4 font-sans text-xs">
      <CodeViewer
        code={schemaSql}
        language="sql"
        title="schema.sql · DDL структура таблиц (PostgreSQL 16)"
        compactHeader
      />
      <CodeViewer
        code={seedSql}
        language="sql"
        title="seed.sql · Тестовые данные и NULL-фикстуры"
        compactHeader
      />
    </div>
  );
};
