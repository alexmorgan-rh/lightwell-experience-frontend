import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import accessibilityStyles from '@patternfly/react-styles/css/utilities/Accessibility/accessibility';

import PreviousUploadsTable, { formatMatchAnalysis } from './PreviousUploadsTable';
import {
  useDeletePreviousUploadMutation,
  usePreviousUploadsQuery,
  useSaveUploadMutation,
  type CoverageUpload,
} from '../hooks/usePreviousUploads';

jest.mock('../hooks/usePreviousUploads');
const mockedList = usePreviousUploadsQuery as jest.Mock;
const mockedDelete = useDeletePreviousUploadMutation as jest.Mock;
const mockDeleteMutate = jest.fn();
const mockedSave = useSaveUploadMutation as jest.Mock;
const mockSaveMutate = jest.fn();

const mockNotify = jest.fn();
jest.mock('Hooks/useNotification', () => () => ({ notify: mockNotify }));

jest.mock('Hooks/Lightwell/navigation/useLightwellRootPath', () => ({
  useLightwellRootPath: () => '/lightwell',
}));

const completed: CoverageUpload = {
  uuid: 'report-1',
  filename: 'payments-pom.xml',
  created_at: '2026-11-30T15:42:00Z',
  last_analyzed_at: '2026-12-08T06:00:00Z',
  exact_matches: 14,
  partial_matches: 20,
  total: 50,
  coverage_improved: false,
  is_tracked: true,
};

const listResult = (uploads: CoverageUpload[], overrides = {}) => ({
  data: { data: uploads, meta: { count: uploads.length, limit: 20, offset: 0 } },
  isLoading: false,
  isError: false,
  isPlaceholderData: false,
  ...overrides,
});

const renderTable = () =>
  render(<PreviousUploadsTable />, {
    wrapper: ({ children }: { children: ReactNode }) => <MemoryRouter>{children}</MemoryRouter>,
  });

describe('formatMatchAnalysis', () => {
  it('counts exact and partial matches against the total', () => {
    expect(formatMatchAnalysis(completed)).toBe('68%');
  });

  it('rounds to a whole percent', () => {
    expect(
      formatMatchAnalysis({ ...completed, exact_matches: 1, partial_matches: 0, total: 3 }),
    ).toBe('33%');
  });

  it('shows a dash when there are no packages', () => {
    expect(formatMatchAnalysis({ ...completed, total: 0 })).toBe('—');
  });
});

describe('PreviousUploadsTable', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedDelete.mockReturnValue({ mutate: mockDeleteMutate, isPending: false });
    mockedSave.mockReturnValue({ mutate: mockSaveMutate, isPending: false });
  });

  it('renders the title and one row per upload', () => {
    mockedList.mockReturnValue(listResult([completed]));
    renderTable();

    expect(screen.getByRole('heading', { name: 'Tracked files' })).toBeInTheDocument();
    const row = screen.getByRole('link', { name: 'payments-pom.xml' }).closest('tr') as HTMLElement;
    expect(within(row).getByText('30 Nov 2026')).toBeInTheDocument();
    expect(within(row).getByText('08 Dec 2026')).toBeInTheDocument();
    expect(within(row).getByText('68%')).toBeInTheDocument();
    // Packages covered (exact + partial of total), exact matches, partial matches.
    expect(within(row).getByText('34 / 50')).toBeInTheDocument();
    expect(within(row).getByText('14')).toBeInTheDocument();
    expect(within(row).getByText('20')).toBeInTheDocument();
  });

  it('shows an "Improved" label next to the % only when coverage improved', () => {
    mockedList.mockReturnValue(
      listResult([
        completed,
        { ...completed, uuid: 'report-2', filename: 'better-pom.xml', coverage_improved: true },
      ]),
    );
    renderTable();

    const plainRow = screen
      .getByRole('link', { name: 'payments-pom.xml' })
      .closest('tr') as HTMLElement;
    const improvedRow = screen
      .getByRole('link', { name: 'better-pom.xml' })
      .closest('tr') as HTMLElement;
    expect(within(plainRow).queryByText('Improved')).not.toBeInTheDocument();
    expect(within(improvedRow).getByText('Improved').closest('.pf-v6-c-label')).toHaveClass(
      'lightwell-lens-improved-label',
    );
    expect(within(improvedRow).getByText('Improved').closest('td')).toHaveTextContent(
      '68%Improved',
    );
  });

  it('links the file name to its Lens analysis', () => {
    mockedList.mockReturnValue(listResult([completed]));
    renderTable();

    const link = screen.getByRole('link', { name: 'payments-pom.xml' });
    expect(link).toHaveAttribute('href', '/lightwell/lens/report-1');
    // Long names truncate in the middle (keeping the extension); PF's tooltip has the full name.
    expect(link.querySelector('.pf-v6-c-truncate')).not.toBeNull();
    expect(screen.queryByRole('link', { name: /View analysis/ })).not.toBeInTheDocument();
  });

  it('gives tracked files a delete button', () => {
    mockedList.mockReturnValue(listResult([completed]));
    renderTable();

    const row = screen.getByRole('link', { name: 'payments-pom.xml' }).closest('tr') as HTMLElement;
    const deleteButton = within(row).getByRole('button', { name: 'Delete payments-pom.xml' });
    // rh-ui trash at PF's lg icon size, matching the analysis page.
    expect(deleteButton.querySelector('.pf-v6-c-icon')).toHaveClass('pf-m-lg');
    expect(within(row).queryByRole('button', { name: /More actions/ })).not.toBeInTheDocument();
  });

  it('shows the data columns, with no visible header text above the actions column', () => {
    mockedList.mockReturnValue(listResult([completed]));
    renderTable();

    const headers = screen.getAllByRole('columnheader');
    expect(headers.map((header) => header.textContent)).toEqual([
      'File name',
      'Uploaded',
      'Last analyzed',
      'Match analysis',
      'Packages covered',
      'Exact matches',
      'Partial matches',
      'Actions', // screen-reader-only text
    ]);
    // The only text in the actions header is PatternFly's visually hidden span.
    expect(headers[7].querySelector('span')).toHaveClass(accessibilityStyles.screenReader);
    // Long headers wrap instead of truncating; data cells stay on one line.
    for (const header of headers.slice(1, 7)) expect(header).toHaveClass('pf-m-wrap');
    const row = screen.getByRole('link', { name: 'payments-pom.xml' }).closest('tr') as HTMLElement;
    const cells = within(row).getAllByRole('cell');
    for (const cell of cells.slice(1, 7)) expect(cell).toHaveClass('pf-m-nowrap');
  });

  it('offers "Save file" in a more-actions menu for an untracked file', async () => {
    mockedList.mockReturnValue(listResult([{ ...completed, is_tracked: false }]));
    mockSaveMutate.mockImplementation((_uuid, { onSuccess }) => onSuccess());
    renderTable();

    expect(screen.queryByRole('button', { name: /^Delete/ })).not.toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: 'More actions for payments-pom.xml' }),
    );
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Save file']);
    await userEvent.click(screen.getByRole('menuitem', { name: 'Save file' }));

    expect(mockSaveMutate).toHaveBeenCalledWith('report-1', expect.any(Object));
    expect(mockNotify).toHaveBeenCalledWith(expect.objectContaining({ title: 'File saved' }));
  });

  it('confirms before deleting, then deletes and notifies', async () => {
    mockedList.mockReturnValue(listResult([completed]));
    mockDeleteMutate.mockImplementation((_uuid, { onSuccess }) => onSuccess());
    renderTable();

    await userEvent.click(screen.getByRole('button', { name: 'Delete payments-pom.xml' }));
    expect(mockDeleteMutate).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(mockDeleteMutate).toHaveBeenCalledWith('report-1', expect.any(Object));
    expect(mockNotify).toHaveBeenCalledWith(expect.objectContaining({ title: 'Upload deleted' }));
  });

  it('does not delete when the confirmation is cancelled', async () => {
    mockedList.mockReturnValue(listResult([completed]));
    renderTable();

    await userEvent.click(screen.getByRole('button', { name: 'Delete payments-pom.xml' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(mockDeleteMutate).not.toHaveBeenCalled();
  });

  it('filters by file name and returns to page 1', async () => {
    mockedList.mockReturnValue(listResult([completed]));
    renderTable();

    await userEvent.type(
      screen.getByRole('textbox', { name: 'Filter tracked files by file name' }),
      'pay',
    );
    await waitFor(() =>
      expect(mockedList).toHaveBeenLastCalledWith(
        1,
        20,
        expect.objectContaining({ search: 'pay' }),
      ),
    );
  });

  it('sorts by every data column', async () => {
    mockedList.mockReturnValue(listResult([completed]));
    renderTable();

    await userEvent.click(screen.getByRole('button', { name: 'Match analysis' }));
    expect(mockedList).toHaveBeenLastCalledWith(
      1,
      20,
      expect.objectContaining({ sortBy: 'match', sortDirection: 'asc' }),
    );

    await userEvent.click(screen.getByRole('button', { name: 'Uploaded' }));
    expect(mockedList).toHaveBeenLastCalledWith(
      1,
      20,
      expect.objectContaining({ sortBy: 'created_at' }),
    );

    await userEvent.click(screen.getByRole('button', { name: 'Last analyzed' }));
    expect(mockedList).toHaveBeenLastCalledWith(
      1,
      20,
      expect.objectContaining({ sortBy: 'last_analyzed_at' }),
    );

    for (const [column, sortBy] of [
      ['Packages covered', 'covered'],
      ['Exact matches', 'exact'],
      ['Partial matches', 'partial'],
    ]) {
      await userEvent.click(screen.getByRole('button', { name: column }));
      expect(mockedList).toHaveBeenLastCalledWith(1, 20, expect.objectContaining({ sortBy }));
    }

    await userEvent.click(screen.getByRole('button', { name: 'File name' }));
    expect(mockedList).toHaveBeenLastCalledWith(
      1,
      20,
      expect.objectContaining({ sortBy: 'filename' }),
    );
  });

  it('offers to clear the filter when nothing matches', async () => {
    mockedList.mockImplementation((_page, _perPage, params) =>
      params?.search ? listResult([]) : listResult([completed]),
    );
    renderTable();

    await userEvent.type(
      screen.getByRole('textbox', { name: 'Filter tracked files by file name' }),
      'zzz',
    );
    expect(await screen.findByText('No tracked files match your filter')).toBeInTheDocument();
  });

  it('shows the empty state when there are no uploads', () => {
    mockedList.mockReturnValue(listResult([]));
    renderTable();

    expect(screen.getByText('No tracked files')).toBeInTheDocument();
  });

  it('shows an error state when the list fails to load', () => {
    mockedList.mockReturnValue(listResult([], { isError: true, data: undefined }));
    renderTable();

    expect(screen.getByText('Unable to load tracked files')).toBeInTheDocument();
  });
});
