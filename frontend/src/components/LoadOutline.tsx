import { Flex, Skeleton, theme } from 'antd';

/** How many rows stand for a table's before they arrive. */
const outlineRows = 5;

/** What stands for a page's content, other than a table, while it first loads. */
export function ContentOutline() {
  return (
    <div aria-busy="true">
      <Skeleton active />
    </div>
  );
}

/** Bars where a table's rows are about to be, so the page holds still when they arrive. */
function OutlineRows() {
  const { token } = theme.useToken();
  return (
    <Flex vertical gap={token.marginMD} aria-busy="true">
      {Array.from({ length: outlineRows }, (_, row) => (
        <Skeleton.Input key={row} active block size="small" />
      ))}
    </Flex>
  );
}

/**
 * What a table is given of its rows, and what it says when it has none. Before the first rows
 * arrive they stand in outline under its column heads, which a report keeps out of sight until then
 * (ReportSheet.module.css); loading again over rows keeps AntD's spinner.
 */
export function tableContent<Row>(
  { dataSource, loading }: { dataSource: Row[] | undefined; loading: boolean },
  emptyText?: React.ReactNode,
) {
  const first = loading && dataSource === undefined;
  return {
    dataSource: first ? [] : dataSource,
    loading: !first && loading,
    locale: { emptyText: first ? <OutlineRows /> : emptyText },
  };
}
