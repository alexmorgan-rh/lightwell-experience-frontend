import { useState } from 'react';
import { AlertVariant, ButtonVariant, Stack, StackItem, Truncate } from '@patternfly/react-core';
import { DataViewState } from '@patternfly/react-data-view/dist/dynamic/DataView';
import { WarningModal } from '@patternfly/react-component-groups';
import { Link } from 'react-router-dom';
import EllipsisVIcon from '@patternfly/react-icons/dist/esm/icons/ellipsis-v-icon';
import RhUiTrashIcon from '@patternfly/react-icons/dist/esm/icons/rh-ui-trash-icon';

import {
  LwDataView,
  type LwDataViewPaginationProps,
  type LwDataViewTh,
  type LwDataViewTr,
} from 'kit/components/assemblies';
import {
  LwButton,
  LwContent,
  LwErrorState,
  LwIcon,
  LwLabel,
  LwMenu,
} from 'kit/components/primitives';
import useNotification from 'Hooks/useNotification';
import useDebounce from 'Hooks/useDebounce';
import { lensNavigationPaths } from 'Hooks/Lightwell/navigation/lightwellNavigationPaths';
import { useLightwellRootPath } from 'Hooks/Lightwell/navigation/useLightwellRootPath';
import { formatDateDDMMMYYYY } from 'helpers';
import '../../../../../styles/lightwell-lens.scss';

import { calculatePageAfterDelete } from '../../Submissions/components/SubmissionsTable';
import {
  useDeletePreviousUploadMutation,
  usePreviousUploadsQuery,
  useSaveUploadMutation,
  type CoverageUpload,
  type CoverageUploadsSortBy,
} from '../hooks/usePreviousUploads';

// Like the repository Packages table: filter by name, sortable columns, server-side
// so ordering spans every page. The file name links to the analysis (Submissions style).
// Eight columns don't fit fixed % widths: PF truncated sortable headers ("Uplo…") and
// wrapped dates. Instead headers wrap (PF wrapping-header pattern) and data cells don't.
// File name has a width so its Truncate can cut long names — verified to fit on one
// line at ~1150px content width.
const WRAP_HEADER = { isSortable: true, modifier: 'wrap' } as const;
const COLUMNS: LwDataViewTh[] = [
  { cell: 'File name', props: { isSortable: true, width: 20 } },
  { cell: 'Uploaded', props: WRAP_HEADER },
  { cell: 'Last analyzed', props: WRAP_HEADER },
  { cell: 'Match analysis', props: WRAP_HEADER },
  { cell: 'Packages covered', props: WRAP_HEADER },
  { cell: 'Exact matches', props: WRAP_HEADER },
  { cell: 'Partial matches', props: WRAP_HEADER },
  // No visible header text for the icon-button column; screen readers still get a name.
  { cell: '', props: { screenReaderText: 'Actions', modifier: 'fitContent' } },
];

/** Column index → backend sort key, for the sortable columns above. */
const SORT_BY_COLUMN: Partial<Record<number, CoverageUploadsSortBy>> = {
  0: 'filename',
  1: 'created_at',
  2: 'last_analyzed_at',
  3: 'match',
  4: 'covered',
  5: 'exact',
  6: 'partial',
};

const coveredCount = (upload: CoverageUpload) => upload.exact_matches + upload.partial_matches;

const matchPercent = (upload: CoverageUpload) =>
  upload.total > 0 ? (coveredCount(upload) / upload.total) * 100 : -1;

/** "Packages covered" = exact + partial matches, out of every package in the file. */
export const formatPackagesCovered = (upload: CoverageUpload): string =>
  upload.total > 0
    ? `${coveredCount(upload).toLocaleString()} / ${upload.total.toLocaleString()}`
    : '—';

/**
 * "Match analysis" = packages with an exact or partial match in Lightwell Network,
 * as a share of all packages in the manifest. Same definition the coverage
 * notification emails use (LWLP-5316 grooming, 2026-11-19).
 */
export const formatMatchAnalysis = (upload: CoverageUpload): string => {
  if (upload.total <= 0) return '—';
  return `${Math.round(matchPercent(upload))}%`;
};

/**
 * "Tracked files": the Lens uploads the user is tracking for coverage improvements,
 * beneath the upload card. Filter by file name; sort by any data column (repository
 * Packages table pattern). Each row's file name links to its Lens analysis and can be deleted (with confirmation). Renders via `LwDataView`.
 */
const PreviousUploadsTable = () => {
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(20);
  const [confirmDelete, setConfirmDelete] = useState<CoverageUpload | null>(null);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<{
    sortBy: CoverageUploadsSortBy;
    sortDirection: 'asc' | 'desc';
  }>();
  // No delay when clearing, so the full list comes straight back.
  const debouncedSearch = useDebounce(search, search ? 500 : 0);

  const rootPath = useLightwellRootPath();
  const { notify } = useNotification();
  const { data, isLoading, isError, isPlaceholderData } = usePreviousUploadsQuery(page, perPage, {
    search: debouncedSearch,
    ...sort,
  });
  const deleteMutation = useDeletePreviousUploadMutation();
  const saveMutation = useSaveUploadMutation();

  const uploads = data?.data ?? [];
  const count = data?.meta?.count ?? 0;

  const handleDelete = (upload: CoverageUpload) =>
    deleteMutation.mutate(upload.uuid, {
      onSuccess: () => {
        // Clamp before the list refetches, so it never requests a now-empty offset.
        setPage((current) => calculatePageAfterDelete(current, perPage, count, 1));
        notify({ variant: AlertVariant.success, title: 'Upload deleted' });
      },
      onError: () =>
        notify({
          variant: AlertVariant.danger,
          title: 'Could not delete upload',
          description: 'Please try again.',
        }),
    });

  const handleSave = (upload: CoverageUpload) =>
    saveMutation.mutate(upload.uuid, {
      onSuccess: () =>
        notify({
          variant: AlertVariant.success,
          title: 'File saved',
          description: `We'll email you when coverage improves for ${upload.filename}.`,
        }),
      onError: () =>
        notify({
          variant: AlertVariant.danger,
          title: 'Could not save file',
          description: 'Please try again.',
        }),
    });

  const rows: LwDataViewTr[] = uploads.map((upload) => ({
    id: upload.uuid,
    row: [
      {
        cell: (
          <LwButton
            variant='link'
            isInline
            component={(props) => (
              <Link
                {...props}
                to={lensNavigationPaths.lensReport(rootPath, upload.uuid)}
                state={{ filename: upload.filename }}
              />
            )}
          >
            {/* Middle truncation keeps the extension; PF's tooltip shows the full name. */}
            <code>
              <Truncate content={upload.filename} position='middle' />
            </code>
          </LwButton>
        ),
        props: { sortValue: upload.filename.toLowerCase() },
      },
      {
        cell: formatDateDDMMMYYYY(upload.created_at),
        props: { sortValue: upload.created_at, modifier: 'nowrap' },
      },
      {
        cell: formatDateDDMMMYYYY(upload.last_analyzed_at),
        props: { sortValue: upload.last_analyzed_at, modifier: 'nowrap' },
      },
      {
        props: { sortValue: matchPercent(upload), modifier: 'nowrap' },
        cell: (
          <>
            {formatMatchAnalysis(upload)}
            {upload.coverage_improved ? (
              <LwLabel status='improved' isCompact className='lightwell-lens-improved-label'>
                Improved
              </LwLabel>
            ) : null}
          </>
        ),
      },
      {
        cell: formatPackagesCovered(upload),
        props: { sortValue: coveredCount(upload), modifier: 'nowrap' },
      },
      {
        cell: upload.exact_matches.toLocaleString(),
        props: { sortValue: upload.exact_matches, modifier: 'nowrap' },
      },
      {
        cell: upload.partial_matches.toLocaleString(),
        props: { sortValue: upload.partial_matches, modifier: 'nowrap' },
      },
      {
        // Tracked: delete (= stop tracking). Untracked: the only action is to save it.
        cell: upload.is_tracked ? (
          <LwButton
            variant='plain'
            aria-label={`Delete ${upload.filename}`}
            // Same sizing as the analysis page delete button (rh-ui icon at PF lg).
            icon={
              <LwIcon size='lg'>
                <RhUiTrashIcon />
              </LwIcon>
            }
            isDisabled={deleteMutation.isPending}
            onClick={() => setConfirmDelete(upload)}
            ouiaId='lens-previous-uploads-delete-button'
          />
        ) : (
          <LwMenu
            isDisabled={saveMutation.isPending}
            toggleProps={{
              variant: 'plain',
              icon: <EllipsisVIcon />,
              'aria-label': `More actions for ${upload.filename}`,
              ouiaId: 'lens-previous-uploads-actions-toggle',
            }}
            popperProps={{ position: 'right' }}
            items={[{ id: 'save', children: 'Save file', onSelect: () => handleSave(upload) }]}
          />
        ),
        // Icon buttons — PF's action-cell padding is sized for them.
        props: { isActionCell: true, modifier: 'fitContent' },
      },
    ],
  }));

  const handleSearchChange = (value: string) => {
    setSearch(value);
    setPage(1);
  };

  const handleSortChange = (columnIndex: number, direction: 'asc' | 'desc') => {
    const sortBy = SORT_BY_COLUMN[columnIndex];
    if (!sortBy) return;
    setSort({ sortBy, sortDirection: direction });
    setPage(1);
  };

  // Server-paginated: controlled so a page change refetches.
  const pagination: LwDataViewPaginationProps = {
    itemCount: count,
    page,
    perPage,
    onSetPage: (_event, newPage) => setPage(newPage),
    onPerPageSelect: (_event, newPerPage, newPage) => {
      setPerPage(newPerPage);
      setPage(newPage);
    },
  };

  return (
    <>
      <Stack hasGutter data-ouia-component-id='lens-previous-uploads'>
        <StackItem>
          <LwContent component='h3'>Tracked files</LwContent>
        </StackItem>
        <StackItem>
          <LwDataView
            aria-label='Tracked files table'
            ouiaId='lens-previous-uploads-table'
            containerOuiaId='lens-previous-uploads-data-view'
            // The page's LwCard is already the container chrome (as on Submissions).
            isCardless
            // That card is glass. Let PF render the table transparent on it (as the
            // Submissions table is); the kit's solid-table default would paint a
            // second background on top of the card's.
            isNoPlainOnGlass={false}
            columns={COLUMNS}
            rows={rows}
            isLoading={isLoading}
            isPlaceholderData={isPlaceholderData}
            activeState={isError ? DataViewState.error : undefined}
            bodyStates={{
              [DataViewState.error]: (
                <LwErrorState
                  titleText='Unable to load tracked files'
                  bodyText='There was an error retrieving data. Check your connection and try again.'
                  customFooter={<></>}
                />
              ),
            }}
            search={{
              value: search,
              onChange: handleSearchChange,
              onClear: () => handleSearchChange(''),
              placeholder: 'Filter by file name',
              ariaLabel: 'Filter tracked files by file name',
            }}
            onSortChange={handleSortChange}
            emptyState={{
              hasActiveFilters: !!search,
              titleText: 'No tracked files match your filter',
              bodyText: 'Clear the filter to see all tracked files.',
              onClearFilters: () => handleSearchChange(''),
              noData: {
                titleText: 'No tracked files',
                bodyText: 'Files you upload and choose to track will appear here.',
              },
            }}
            pagination={pagination}
          />
        </StackItem>
      </Stack>

      {confirmDelete ? (
        <WarningModal
          isOpen
          title='Delete upload?'
          withCheckbox={false}
          confirmButtonLabel='Delete'
          confirmButtonVariant={ButtonVariant.danger}
          onConfirm={() => {
            handleDelete(confirmDelete);
            setConfirmDelete(null);
          }}
          onClose={() => setConfirmDelete(null)}
          ouiaId='lens-previous-uploads-delete-confirm'
        >
          {`This permanently deletes "${confirmDelete.filename}" and its analysis. This cannot be undone.`}
        </WarningModal>
      ) : null}
    </>
  );
};

export default PreviousUploadsTable;
