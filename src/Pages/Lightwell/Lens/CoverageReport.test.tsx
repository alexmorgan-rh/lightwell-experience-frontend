import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRemoteHook } from '@scalprum/react-core';
import { useFlag } from '@unleash/proxy-client-react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import CoverageReport from './CoverageReport';
import { useCoverageReport } from './hooks/useCoverageReport';
import {
  defaultCoverageReportItem,
  defaultCoverageReportPackagesItem,
  ReactQueryTestWrapper,
} from 'testingHelpers';
import { useLightwellNavigateTo } from 'Hooks/Lightwell/navigation/useLightwellNavigateTo';
import { useCoverageReportPackagesQuery } from 'services/Lightwell/CoverageReportsQueries';

jest.mock('@redhat-cloud-services/frontend-components/useChrome', () => ({
  useChrome: () => ({
    requestPdf: jest.fn(),
  }),
}));

jest.mock('Hooks/useNotification', () => () => ({ notify: jest.fn() }));
jest.mock('Hooks/useErrorNotification', () => () => jest.fn());

jest.mock('./hooks/useCoverageReport');

const mockSaveMutate = jest.fn();
const mockDeleteMutate = jest.fn();
let mockIsTracked = false;
jest.mock('./hooks/usePreviousUploads', () => ({
  useSaveUploadMutation: () => ({ mutate: mockSaveMutate, isPending: false }),
  useDeletePreviousUploadMutation: () => ({ mutate: mockDeleteMutate, isPending: false }),
  useUploadTrackedQuery: () => ({ data: mockIsTracked, isLoading: false }),
}));

jest.mock('@scalprum/react-core', () => ({
  useRemoteHook: jest.fn(),
}));

jest.mock('@unleash/proxy-client-react', () => ({
  useFlag: jest.fn(() => true),
}));

jest.mock('Hooks/Lightwell/navigation/useLightwellRootPath', () => ({
  useLightwellRootPath: jest.fn(() => '/lightwell'),
}));

// Kit chart assemblies are tested in their own files; silence them here.
// They now import from unit paths (not the barrel) so victory stays off non-chart routes.
jest.mock('kit/components/assemblies/metrics/donut/metrics-donut-chart', () => ({
  LwMetricsDonutChart: () => null,
}));
jest.mock('kit/components/assemblies/metrics/stack/metrics-stack-chart', () => ({
  LwMetricsStackChart: () => null,
}));

jest.mock('services/Lightwell/CoverageReportsQueries', () => ({
  ...jest.requireActual('services/Lightwell/CoverageReportsQueries'),
  useCoverageReportPackagesQuery: jest.fn(),
}));

const mockNavigateTo = jest.fn();

jest.mock('Hooks/Lightwell/navigation/useLightwellNavigateTo', () => ({
  useLightwellNavigateTo: jest.fn(),
}));

const renderCoverageReport = () =>
  render(
    <ReactQueryTestWrapper>
      <CoverageReport />
    </ReactQueryTestWrapper>,
  );

describe('CoverageReport', () => {
  beforeEach(() => {
    mockSaveMutate.mockReset();
    mockDeleteMutate.mockReset();
    mockIsTracked = false;
    (useFlag as jest.Mock).mockReturnValue(true);
    (useCoverageReport as jest.Mock).mockReturnValue({
      filename: 'test-sbom.json',
      report: defaultCoverageReportItem,
      isLoading: false,
      startOver: jest.fn(),
    });
    (useCoverageReportPackagesQuery as jest.Mock).mockReturnValue({
      isLoading: false,
      isFetching: false,
      isError: false,
      data: {
        data: defaultCoverageReportPackagesItem,
        meta: { count: 3, limit: 20, offset: 0 },
      },
    });
    (useLightwellNavigateTo as jest.Mock).mockReturnValue({
      navigateTo: mockNavigateTo,
    });
  });

  it('shows "New analysis" when a report is complete', () => {
    renderCoverageReport();
    expect(screen.getByRole('button', { name: 'New analysis' })).toBeInTheDocument();
  });

  it('shows the Lens > analysis breadcrumb in the page when chrome breadcrumbs are off', async () => {
    (useFlag as jest.Mock).mockReturnValue(false);
    const startOver = jest.fn();
    (useCoverageReport as jest.Mock).mockReturnValue({
      filename: 'test-sbom.json',
      report: defaultCoverageReportItem,
      isLoading: false,
      startOver,
    });
    renderCoverageReport();

    const breadcrumb = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(within(breadcrumb).getByText('test-sbom.json')).toBeInTheDocument();
    await userEvent.click(within(breadcrumb).getByRole('button', { name: 'Lightwell Lens' }));
    expect(startOver).toHaveBeenCalled();
  });

  it('hands the breadcrumb trail to chrome when chrome breadcrumbs are on', () => {
    // Real route, so the report id comes from the URL as it does in the app.
    render(
      <ReactQueryTestWrapper>
        <MemoryRouter initialEntries={[`/lens/${defaultCoverageReportItem.uuid}`]}>
          <Routes>
            <Route path='lens/:reportUUID' element={<CoverageReport />} />
          </Routes>
        </MemoryRouter>
      </ReactQueryTestWrapper>,
    );
    expect(screen.queryByRole('navigation', { name: 'Breadcrumb' })).not.toBeInTheDocument();
    expect(useRemoteHook).toHaveBeenLastCalledWith(
      expect.objectContaining({
        args: [
          [
            { pathname: '/lightwell/lens', title: 'Lightwell Lens' },
            {
              pathname: `/lightwell/lens/${defaultCoverageReportItem.uuid}`,
              title: 'test-sbom.json',
            },
          ],
          { dropLastChromeSegment: true },
        ],
      }),
    );
  });

  it('offers "Save file" in a more-actions menu while the file is untracked', async () => {
    renderCoverageReport();

    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'More actions' }));
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Save file']);
    await userEvent.click(screen.getByRole('menuitem', { name: 'Save file' }));
    expect(mockSaveMutate).toHaveBeenCalledWith(defaultCoverageReportItem.uuid, expect.any(Object));
  });

  it('shows a delete button, and skips the upload offer, once the file is tracked', () => {
    mockIsTracked = true;
    (useCoverageReport as jest.Mock).mockReturnValue({
      filename: 'test-sbom.json',
      report: defaultCoverageReportItem,
      isNewUpload: true,
      isLoading: false,
      startOver: jest.fn(),
    });
    renderCoverageReport();

    const deleteButton = screen.getByRole('button', { name: 'Delete' });
    // Plain icon button with the rh-ui trash at PF's lg icon size.
    expect(deleteButton).toHaveClass('pf-m-plain');
    expect(deleteButton.querySelector('.pf-v6-c-icon')).toHaveClass('pf-m-lg');
    expect(screen.queryByRole('button', { name: 'More actions' })).not.toBeInTheDocument();
    expect(screen.queryByText('Get notified when coverage improves')).not.toBeInTheDocument();
  });

  it('confirms before deleting a tracked file, then deletes and returns to Lens', async () => {
    mockIsTracked = true;
    const startOver = jest.fn();
    (useCoverageReport as jest.Mock).mockReturnValue({
      filename: 'test-sbom.json',
      report: defaultCoverageReportItem,
      isLoading: false,
      startOver,
    });
    mockDeleteMutate.mockImplementation((_uuid, { onSuccess }) => onSuccess());
    renderCoverageReport();

    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(mockDeleteMutate).not.toHaveBeenCalled();
    expect(screen.getByText(/permanently deletes "test-sbom.json"/)).toBeInTheDocument();

    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    expect(mockDeleteMutate).toHaveBeenCalledWith(
      defaultCoverageReportItem.uuid,
      expect.any(Object),
    );
    expect(startOver).toHaveBeenCalled();
  });

  it('does not offer tracking when opening an existing analysis', () => {
    renderCoverageReport();
    expect(screen.queryByText('Get notified when coverage improves')).not.toBeInTheDocument();
  });

  it('offers to track the file right after an upload', async () => {
    (useCoverageReport as jest.Mock).mockReturnValue({
      filename: 'test-sbom.json',
      report: defaultCoverageReportItem,
      isNewUpload: true,
      isLoading: false,
      startOver: jest.fn(),
    });
    mockSaveMutate.mockImplementation((_uuid, { onSuccess }) => onSuccess());
    renderCoverageReport();

    const alert = screen
      .getByText('Get notified when coverage improves')
      .closest('.pf-v6-c-alert') as HTMLElement;
    expect(alert).toHaveClass('pf-m-info');

    await userEvent.click(
      within(alert).getByRole('button', { name: 'Keep file and track improvements' }),
    );
    expect(mockSaveMutate).toHaveBeenCalledWith(defaultCoverageReportItem.uuid, expect.any(Object));
    expect(screen.queryByText('Get notified when coverage improves')).not.toBeInTheDocument();
  });

  it('lets the user dismiss the tracking offer without saving', async () => {
    (useCoverageReport as jest.Mock).mockReturnValue({
      filename: 'test-sbom.json',
      report: defaultCoverageReportItem,
      isNewUpload: true,
      isLoading: false,
      startOver: jest.fn(),
    });
    renderCoverageReport();

    const alert = screen
      .getByText('Get notified when coverage improves')
      .closest('.pf-v6-c-alert') as HTMLElement;
    expect(within(alert).queryByRole('button', { name: "Don't track" })).not.toBeInTheDocument();
    await userEvent.click(within(alert).getByRole('button', { name: /Close/ }));
    expect(mockSaveMutate).not.toHaveBeenCalled();
    expect(screen.queryByText('Get notified when coverage improves')).not.toBeInTheDocument();
  });

  it('shows no improvement alert when nothing has changed', () => {
    renderCoverageReport();
    expect(screen.queryByText(/Match coverage improved/)).not.toBeInTheDocument();
  });

  it('shows a dismissible success alert describing what improved', async () => {
    const report = {
      ...defaultCoverageReportItem,
      total: 100,
      exact_matches: 60,
      partial_matches: 28,
    };
    (useCoverageReport as jest.Mock).mockReturnValue({
      filename: 'test-sbom.json',
      report,
      improvement: {
        since: '2026-11-30T15:42:00Z',
        previous_matched: 84,
        newly_matched: ['io.netty:netty-codec-http', 'a2a-sdk'],
      },
      isLoading: false,
      startOver: jest.fn(),
    });
    renderCoverageReport();

    const alert = screen
      .getByText('Match coverage improved from 84% to 88%')
      .closest('.pf-v6-c-alert') as HTMLElement;
    expect(alert).toHaveClass('pf-m-success');
    expect(alert).toHaveTextContent(
      '2 packages that had no match when this file was analyzed on 30 Nov 2026 are now in Lightwell Network: io.netty:netty-codec-http, a2a-sdk.',
    );

    await userEvent.click(within(alert).getByRole('button', { name: /Close/ }));
    expect(screen.queryByText(/Match coverage improved/)).not.toBeInTheDocument();
  });

  it('displays the match analysis title and manifest filename', () => {
    renderCoverageReport();
    expect(
      screen.getByRole('heading', { name: 'Match analysis for test-sbom.json' }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/not accurate by itself/)).not.toBeInTheDocument();
  });

  it('displays coverage summary with in-network percentage and match counts', () => {
    renderCoverageReport();
    expect(
      screen.getByRole('heading', {
        level: 3,
        name: /75% of packages match the Lightwell Network catalog/,
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 4, name: '60' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 4, name: '15' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 4, name: '25' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 4, name: 'Summary' })).toBeInTheDocument();
    expect(screen.getByText('Exact match')).toBeInTheDocument();
    expect(screen.getByText('Partial match')).toBeInTheDocument();
  });

  it.each([0, undefined])('hides the skipped-package warning for count %s', (skipped_entries) => {
    (useCoverageReport as jest.Mock).mockReturnValue({
      report: { ...defaultCoverageReportItem, skipped_entries },
      isLoading: false,
      startOver: jest.fn(),
    });
    renderCoverageReport();
    expect(screen.queryByRole('heading', { name: /packages? skipped/ })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'View supported formats' }),
    ).not.toBeInTheDocument();
  });

  it.each([
    [1, '1 package skipped', "Its entry doesn't match a supported format."],
    [987, '987 packages skipped', "Their entries don't match a supported format."],
  ])(
    'shows the warning and format help for %s skipped packages',
    async (skipped_entries, title, message) => {
      (useCoverageReport as jest.Mock).mockReturnValue({
        filename: 'test-sbom.json',
        report: { ...defaultCoverageReportItem, skipped_entries },
        isLoading: false,
        startOver: jest.fn(),
      });
      renderCoverageReport();
      expect(screen.getByRole('heading', { name: new RegExp(title) })).toBeInTheDocument();
      expect(screen.getByText(message)).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'View supported formats' }));
      expect(await screen.findByText('What should my manifest contain?')).toBeInTheDocument();
      expect(screen.getByText('What is the maximum manifest size?')).toBeInTheDocument();
    },
  );

  it('displays the CVEs fixed card with per-severity counts', () => {
    renderCoverageReport();
    expect(screen.getByRole('heading', { level: 4, name: 'Fixed CVEs' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 3, name: 'CVEs fixed' })).not.toBeInTheDocument();
    expect(screen.getByText('Critical')).toBeInTheDocument();
    expect(screen.getByText('Important')).toBeInTheDocument();
    expect(screen.getByText('Moderate')).toBeInTheDocument();
    expect(screen.getByText('Low')).toBeInTheDocument();
    expect(screen.getByText('12')).toBeInTheDocument();
    expect(screen.getByText('34')).toBeInTheDocument();
    expect(screen.getByText('18')).toBeInTheDocument();
    expect(screen.getByText('7')).toBeInTheDocument();
  });

  it('hides the CVEs fixed card when every severity count is zero', () => {
    (useCoverageReport as jest.Mock).mockReturnValue({
      filename: 'test-sbom.json',
      report: {
        ...defaultCoverageReportItem,
        cve_summary: { critical: 0, important: 0, moderate: 0, low: 0 },
      },
      isLoading: false,
      startOver: jest.fn(),
    });

    renderCoverageReport();

    expect(screen.queryByRole('heading', { level: 3, name: 'CVEs fixed' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Fixed CVEs' })).not.toBeInTheDocument();
  });

  it('displays ecosystem breakdown with package counts', () => {
    renderCoverageReport();
    expect(
      screen.getByRole('heading', { level: 3, name: 'Packages by ecosystem' }),
    ).toBeInTheDocument();
    const paragraphs = screen.getAllByRole('paragraph');
    expect(paragraphs.some((p) => p.textContent?.includes('75 of 100 packages'))).toBe(true);
  });
});
