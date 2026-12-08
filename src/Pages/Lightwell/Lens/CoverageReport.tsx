import { useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useRemoteHook } from '@scalprum/react-core';
import { useFlag } from '@unleash/proxy-client-react';
import {
  LwButtonGroup,
  LwMetricsCard,
  LwMetricsCount,
  LwMetricsCountSlots,
  LwPageHeader,
  PageChromeSlot,
  PageChromeSlotFooter,
  PageChromeSlots,
  PageTitleStack,
  type LwMetricsStackSeries,
} from 'kit/components/assemblies';
// Victory-backed charts imported from unit paths (not the barrel) so victory stays
// on chart routes only — see kit/components/assemblies/index.ts.
import { LwMetricsDonutChart } from 'kit/components/assemblies/metrics/donut/metrics-donut-chart';
import { LwMetricsStackChart } from 'kit/components/assemblies/metrics/stack/metrics-stack-chart';
import {
  Alert,
  AlertActionCloseButton,
  AlertActionLink,
  AlertVariant,
  Breadcrumb,
  BreadcrumbItem,
  ButtonVariant,
  CardBody,
  Content,
  Flex,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalVariant,
  PageBreadcrumb,
  PageSection,
  Title,
  Truncate,
} from '@patternfly/react-core';
import { PlusIcon } from '@patternfly/react-icons';
import EllipsisVIcon from '@patternfly/react-icons/dist/esm/icons/ellipsis-v-icon';
import RhUiTrashIcon from '@patternfly/react-icons/dist/esm/icons/rh-ui-trash-icon';
import { WarningModal } from '@patternfly/react-component-groups';
import text from '@patternfly/react-styles/css/utilities/Text/text';
import PackageCoverageTable from './components/PackageCoverageTable';
import CveFixesBlock from './components/CveFixesBlock';
import ManifestFormatPopover from './components/ManifestFormatPopover';
import { fetchAllCoveragePackages } from './components/ExportMenu';
import { buildCoveragePdfPayload, COVERAGE_PDF_MAX_PACKAGES } from './pdf/coveragePdf';
import { getCoverageReportPackages } from 'services/Lightwell/CoverageReportsApi';
import { useCoverageReport } from './hooks/useCoverageReport';
import {
  useDeletePreviousUploadMutation,
  useSaveUploadMutation,
  useUploadTrackedQuery,
} from './hooks/usePreviousUploads';
import { lensNavigationPaths } from 'Hooks/Lightwell/navigation/lightwellNavigationPaths';
import { usePackageCoverageTable } from './hooks/usePackageCoverageTable';
import Loader from 'components/Loader';
import LightwellNotFound from '../components/LightwellNotFound';
import type { EcosystemInfo } from './utils/ecosystem';
import { getTotalCveCount } from './utils/cveSeverity';
import { useLightwellRootPath } from '../../../Hooks/Lightwell/navigation/useLightwellRootPath';
import { useChrome } from '@redhat-cloud-services/frontend-components/useChrome';
import type { PDFRequestPayload } from '@redhat-cloud-services/types';
import useNotification from 'Hooks/useNotification';
import useErrorNotification from 'Hooks/useErrorNotification';
import {
  PDF_GENERATING_NOTIFICATION,
  PDF_READY_NOTIFICATION,
  exportToCsv,
  exportToJson,
  type ExportFormat,
} from '../utils/exportUtils';
import {
  LwAlert,
  LwButton,
  LwCard,
  LwIcon,
  LwMenu,
  LwModal,
  LwTitle,
} from 'kit/components/primitives';
import { formatDateDDMMMYYYY } from 'helpers';
import { useContainerWidth } from '../hooks/useContainerWidth';
import {
  COVERAGE_DONUT_WIDTH,
  getDonutData,
  getDonutLabel,
  getMatchedPackagePercentage,
  getMatchDonutChartHeight,
} from './charts/matchDonutModel';
import { ECOSYSTEM_CHART_MIN_WIDTH } from './charts/chartTheme';
import {
  getEcosystemBarChartHeight,
  getEcosystemChartA11yTable,
  getEcosystemChartModel,
} from './charts/ecosystemBarModel';

const DROP_LAST_CHROME_SEGMENT_OPTIONS = { dropLastChromeSegment: true };

const CoverageReport = () => {
  const { reportUUID } = useParams();
  const { filename, report, improvement, isNewUpload, isLoading, isError, error, startOver } =
    useCoverageReport(reportUUID);
  const [isImprovementDismissed, setIsImprovementDismissed] = useState(false);
  const [isNotifyOfferDismissed, setIsNotifyOfferDismissed] = useState(false);
  const saveMutation = useSaveUploadMutation();
  const deleteMutation = useDeletePreviousUploadMutation();
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
  const { data: isTracked = false, isLoading: isTrackedLoading } =
    useUploadTrackedQuery(reportUUID);
  const rootPath = useLightwellRootPath();
  const appBreadcrumbsEnabled = useFlag('platform.chrome.app-breadcrumbs');
  // Same trail as the Repositories → repository → package pages: parent, then this page.
  const analysisCrumbTitle = filename ?? 'Match analysis';
  const breadcrumbs = useMemo(
    () => [
      { pathname: lensNavigationPaths.lens(rootPath), title: 'Lightwell Lens' },
      {
        pathname: lensNavigationPaths.lensReport(rootPath, reportUUID ?? ''),
        title: analysisCrumbTitle,
      },
    ],
    [rootPath, reportUUID, analysisCrumbTitle],
  );

  useRemoteHook({
    scope: 'chrome',
    module: './breadcrumbs/useReplaceBreadcrumbs',
    args: appBreadcrumbsEnabled ? [breadcrumbs, DROP_LAST_CHROME_SEGMENT_OPTIONS] : [[]],
  });

  const { containerRef: donutContainerRef, width: donutWidth } =
    useContainerWidth(COVERAGE_DONUT_WIDTH);
  const { containerRef: stackContainerRef, width: stackWidth } =
    useContainerWidth(ECOSYSTEM_CHART_MIN_WIDTH);

  const ecosystems: EcosystemInfo[] = useMemo(
    () =>
      report?.ecosystem_coverage_summary.map(({ ecosystem, supported }) => ({
        name: ecosystem,
        supported,
      })) ?? [],
    [report],
  );

  // Lifted so the export reuses whatever filters the table currently has applied.
  const table = usePackageCoverageTable(ecosystems);

  const [isExporting, setIsExporting] = useState(false);
  // Holds the report the warning was raised for, not just "is it open". The count
  // request is async, so navigating to another report mid-flight would otherwise
  // leave the old report's warning on screen wired to the new report's export.
  const [pdfLimitReportUuid, setPdfLimitReportUuid] = useState<string | null>(null);
  const { notify } = useNotification();
  const errorNotifier = useErrorNotification();
  const { requestPdf } = useChrome();

  const percentage = report ? getMatchedPackagePercentage(report) : 0;
  const donutData = useMemo(() => (report ? getDonutData(report) : []), [report]);
  const stackModel = useMemo(() => (report ? getEcosystemChartModel(report) : null), [report]);

  const matchCountItems = useMemo(() => {
    if (!report) return [];
    return [
      <LwMetricsCount
        key='exact'
        value={report.exact_matches}
        label='Exact match'
        tooltip='Package name and version found in the catalog.'
        color='exact'
      />,
      <LwMetricsCount
        key='partial'
        value={report.partial_matches}
        label='Partial match'
        tooltip="Package name found in the catalog, but not the specific version you're running."
        color='partial'
      />,
      <LwMetricsCount
        key='none'
        value={report.unmatched}
        label='No match'
        tooltip='Package not found in the catalog or belongs to an unsupported ecosystem. No match packages are automatically logged for future consideration.'
        color='none'
      />,
    ];
  }, [report]);

  const stackSeries: LwMetricsStackSeries[] = useMemo(() => {
    if (!stackModel) return [];
    return [
      { id: 'exact', label: 'Exact match', data: stackModel.exactPackages },
      { id: 'partial', label: 'Partial match', data: stackModel.partialPackages },
      { id: 'none', label: 'No match', data: stackModel.unmatchedPackages },
    ];
  }, [stackModel]);

  const stackA11yTable = useMemo(() => {
    if (!stackModel) return undefined;
    const a11y = getEcosystemChartA11yTable(stackModel);
    return {
      caption: 'Package matches by ecosystem',
      columns: a11y.columns,
      rows: a11y.rows.map(({ ecosystem, values }) => ({
        rowHeader: ecosystem,
        values,
      })),
    };
  }, [stackModel]);

  if (isLoading) return <Loader />;
  if (isError) throw error;
  if (!report) return <LightwellNotFound />;

  // Tracking is opt-in (LWLP-5316): a fresh upload is untracked until the user
  // saves it — from the "Save file" action or the offer shown right after upload.
  // Tracked files get coverage emails; deleting the file is how tracking stops.
  const handleSave = ({ fromTrackOffer = false } = {}) =>
    saveMutation.mutate(report.uuid, {
      onSuccess: () => {
        setIsNotifyOfferDismissed(true);
        notify({
          variant: AlertVariant.success,
          title: fromTrackOffer ? 'Tracking improvements for this file' : 'File saved',
          description: "We'll email you when coverage improves for this file.",
        });
      },
      onError: () =>
        notify({
          variant: AlertVariant.danger,
          title: 'Could not save file',
          description: 'Please try again.',
        }),
    });

  // Same confirm-then-delete flow as the Tracked files table; afterwards there's
  // no analysis left to show, so go back to the Lens upload page.
  const handleDelete = () =>
    deleteMutation.mutate(report.uuid, {
      onSuccess: () => {
        notify({ variant: AlertVariant.success, title: 'Upload deleted' });
        startOver();
      },
      onError: () =>
        notify({
          variant: AlertVariant.danger,
          title: 'Could not delete upload',
          description: 'Please try again.',
        }),
    });

  // Drives every CVE surface (summary card, table columns, exports): when the
  // net-delta totals are all zero no package has CVE data worth showing.
  const hasCveData = getTotalCveCount(report.cve_summary) > 0;
  const inCatalog = report.exact_matches + report.partial_matches;
  const skippedEntries = report.skipped_entries ?? 0;

  const handleExport = async (format: ExportFormat, overviewOnly = false) => {
    if (isExporting) return;
    setIsExporting(true);
    // Pin the export to the report and filters it started on: both can change
    // under us while the requests below are in flight.
    const exportUuid = report.uuid;
    const exportFilters = table.debouncedFilters;
    try {
      if (format === 'pdf') {
        let packageCount: number | undefined;
        if (!overviewOnly) {
          // Count against the export's own filters, not the table's loaded page.
          const { meta } = await getCoverageReportPackages(exportUuid, 1, 1, exportFilters);
          if (meta.count > COVERAGE_PDF_MAX_PACKAGES) {
            setPdfLimitReportUuid(exportUuid);
            return;
          }
          packageCount = meta.count;
        }
        notify(PDF_GENERATING_NOTIFICATION);
        const payload = buildCoveragePdfPayload({
          uuid: exportUuid,
          filename,
          filters: exportFilters,
          includeCveData: hasCveData,
          includePackages: !overviewOnly,
          packageCount,
        }) as unknown as PDFRequestPayload;
        await requestPdf({ filename: `lightwell-match-analysis-${exportUuid}.pdf`, payload });
        notify(PDF_READY_NOTIFICATION);
        return;
      }
      const packages = await fetchAllCoveragePackages(exportUuid, exportFilters);
      const rows = hasCveData
        ? packages
        : packages.map(({ cve_count, cve_range, ...rest }) => {
            void cve_count;
            void cve_range;
            return rest;
          });
      if (format === 'csv') {
        exportToCsv(rows, `lightwell-match-analysis-${exportUuid}.csv`);
      } else {
        exportToJson(rows, `lightwell-match-analysis-${exportUuid}.json`);
      }
    } catch (err) {
      errorNotifier(
        'Error exporting report',
        'Unable to export the match analysis report',
        err,
        'coverage-export-error',
      );
    } finally {
      setIsExporting(false);
    }
  };

  const matchAnalysisTitle = filename ? (
    <Title headingLevel='h1' ouiaId='lightwell-coverage-header'>
      Match analysis for{' '}
      <strong>
        <span
          style={{
            display: 'inline-block',
            maxWidth: '24rem',
            verticalAlign: 'bottom',
          }}
        >
          <Truncate content={filename} position='middle' />
        </span>
      </strong>
    </Title>
  ) : (
    'Match analysis'
  );

  return (
    <>
      {!appBreadcrumbsEnabled && (
        <PageBreadcrumb isWidthLimited>
          <Breadcrumb ouiaId='lightwell-lens-report-breadcrumb'>
            <BreadcrumbItem component='button' onClick={startOver}>
              Lightwell Lens
            </BreadcrumbItem>
            <BreadcrumbItem isActive>{analysisCrumbTitle}</BreadcrumbItem>
          </Breadcrumb>
        </PageBreadcrumb>
      )}
      <LwPageHeader hero bodyWidth='100%' bodyMaxWidth='100%'>
        <PageChromeSlots>
          <PageChromeSlot>
            <Flex
              gap={{ default: 'gapXl' }}
              justifyContent={{ default: 'justifyContentSpaceBetween' }}
              alignSelf={{ default: 'alignSelfStretch' }}
              style={{ width: '100%' }}
            >
              <PageTitleStack title={matchAnalysisTitle} ouiaId='lightwell-coverage-header' />
              <LwButtonGroup>
                <LwButton
                  variant='secondary'
                  icon={<PlusIcon />}
                  ouiaId='lightwell-new-analysis-button'
                  onClick={startOver}
                >
                  New analysis
                </LwButton>
                <LwMenu
                  label='Export as'
                  busyLabel='Exporting'
                  isBusy={isExporting}
                  isDisabled={!report.uuid}
                  toggleProps={{ variant: 'primary', ouiaId: 'lightwell-coverage-export-toggle' }}
                  popperProps={{ position: 'right' }}
                  items={[
                    {
                      id: 'csv',
                      children: 'CSV',
                      onSelect: () => void handleExport('csv'),
                    },
                    {
                      id: 'json',
                      children: 'JSON',
                      onSelect: () => void handleExport('json'),
                    },
                    {
                      id: 'pdf',
                      children: 'PDF',
                      onSelect: () => void handleExport('pdf'),
                    },
                  ]}
                />
                {isTracked ? (
                  <LwButton
                    variant='plain'
                    aria-label='Delete'
                    // rh-ui icons sit on a padded 32-unit grid: at the 14px default the bin
                    // reads smaller than its neighbours' icons. PF's lg icon (16px) evens it
                    // out; the button stays a 37px square, level with the adjacent buttons.
                    icon={
                      <LwIcon size='lg'>
                        <RhUiTrashIcon />
                      </LwIcon>
                    }
                    isDisabled={deleteMutation.isPending}
                    onClick={() => setIsConfirmingDelete(true)}
                    ouiaId='lightwell-coverage-delete-button'
                  />
                ) : (
                  <LwMenu
                    isDisabled={isTrackedLoading || saveMutation.isPending}
                    toggleProps={{
                      variant: 'plain',
                      icon: <EllipsisVIcon />,
                      'aria-label': 'More actions',
                      ouiaId: 'lightwell-coverage-more-actions-toggle',
                    }}
                    popperProps={{ position: 'right' }}
                    items={[{ id: 'save', children: 'Save file', onSelect: () => handleSave() }]}
                  />
                )}
              </LwButtonGroup>
            </Flex>
            {isNewUpload && !isNotifyOfferDismissed && !isTracked ? (
              <PageChromeSlotFooter>
                <LwAlert
                  variant='info'
                  isInline
                  title='Get notified when coverage improves'
                  actionLinks={
                    <>
                      <AlertActionLink
                        onClick={() => handleSave({ fromTrackOffer: true })}
                        isDisabled={saveMutation.isPending}
                      >
                        Track improvements for this file
                      </AlertActionLink>
                      <AlertActionLink onClick={() => setIsNotifyOfferDismissed(true)}>
                        Don&apos;t track
                      </AlertActionLink>
                    </>
                  }
                  ouiaId='lightwell-coverage-notify-offer-alert'
                >
                  Lightwell Network adds packages regularly. We can email you when more of the
                  packages in this file have a match.
                </LwAlert>
              </PageChromeSlotFooter>
            ) : null}
            {improvement && !isImprovementDismissed ? (
              <PageChromeSlotFooter>
                <LwAlert
                  variant='success'
                  isInline
                  title={`Match coverage improved from ${getMatchedPackagePercentage({
                    exact_matches: improvement.previous_matched,
                    partial_matches: 0,
                    total: report.total,
                  })}% to ${percentage}%`}
                  actionClose={
                    <AlertActionCloseButton onClose={() => setIsImprovementDismissed(true)} />
                  }
                  ouiaId='lightwell-coverage-improvement-alert'
                >
                  {improvement.newly_matched.length}{' '}
                  {improvement.newly_matched.length === 1 ? 'package' : 'packages'} that had no
                  match when this file was analyzed on {formatDateDDMMMYYYY(improvement.since)}{' '}
                  {improvement.newly_matched.length === 1 ? 'is' : 'are'} now in Lightwell Network:{' '}
                  {improvement.newly_matched.join(', ')}.
                </LwAlert>
              </PageChromeSlotFooter>
            ) : null}
          </PageChromeSlot>
        </PageChromeSlots>

        <PageChromeSlots>
          <PageChromeSlot style={{ flex: 'none' }}>
            <LwMetricsDonutChart
              data={donutData}
              width={donutWidth}
              height={getMatchDonutChartHeight(donutWidth)}
              title={`${percentage}%`}
              subTitle='packages matched'
              ariaDesc='Match summary donut chart'
              getLabel={getDonutLabel}
              containerRef={donutContainerRef}
            />
          </PageChromeSlot>
          <PageChromeSlot style={{ flex: 1, alignItems: 'start' }}>
            <LwTitle headingLevel='h3' size='2xl'>
              <strong>{percentage}%</strong> of packages match the Lightwell Network catalog
            </LwTitle>
            <Content component='p' className={text.textColorSubtle}>
              Includes packages from every detected ecosystem, even those the catalog does not
              support.
            </Content>
            <Flex
              gap={{ default: 'gapXl' }}
              alignItems={{ default: 'alignItemsFlexStart' }}
              flexWrap={{ default: 'wrap' }}
              style={{ width: '100%' }}
            >
              <Flex direction={{ default: 'column' }} gap={{ default: 'gapMd' }}>
                <LwTitle headingLevel='h4'>Summary</LwTitle>
                <LwMetricsCard>
                  <LwMetricsCountSlots>{matchCountItems}</LwMetricsCountSlots>
                </LwMetricsCard>
              </Flex>
              {hasCveData ? (
                <Flex direction={{ default: 'column' }} gap={{ default: 'gapMd' }}>
                  <LwTitle headingLevel='h4'>Fixed CVEs</LwTitle>
                  <CveFixesBlock report={report} />
                </Flex>
              ) : null}
            </Flex>
          </PageChromeSlot>
        </PageChromeSlots>

        <PageChromeSlots>
          <PageChromeSlot>
            <LwTitle headingLevel='h3' size='xl'>
              Packages by ecosystem
            </LwTitle>
            <Content component='p'>
              <strong>{inCatalog}</strong> of <strong>{report.total}</strong> packages found in the
              Lightwell Network catalog.
            </Content>
          </PageChromeSlot>
        </PageChromeSlots>

        <PageChromeSlots>
          <PageChromeSlot style={{ width: '100%' }}>
            <LwMetricsStackChart
              series={stackSeries}
              width={stackWidth}
              height={getEcosystemBarChartHeight(report.ecosystem_coverage_summary.length)}
              containerRef={stackContainerRef}
              a11yTable={stackA11yTable}
            />
          </PageChromeSlot>
        </PageChromeSlots>

        {skippedEntries > 0 && (
          <PageChromeSlots>
            <PageChromeSlot>
              <Alert
                variant='warning'
                isInline
                title={`${skippedEntries} ${skippedEntries === 1 ? 'package' : 'packages'} skipped`}
              >
                <div>
                  {skippedEntries === 1
                    ? "Its entry doesn't match a supported format."
                    : "Their entries don't match a supported format."}{' '}
                  <ManifestFormatPopover label='View supported formats' />
                </div>
              </Alert>
            </PageChromeSlot>
          </PageChromeSlots>
        )}
      </LwPageHeader>

      <PageSection aria-label='Match analysis packages' hasBodyWrapper={false}>
        <LwCard>
          <CardBody>
            <PackageCoverageTable
              uuid={report.uuid}
              ecosystems={ecosystems}
              table={table}
              showCveColumns={hasCveData}
            />
          </CardBody>
        </LwCard>
      </PageSection>
      <LwModal
        variant={ModalVariant.medium}
        position='top'
        isOpen={pdfLimitReportUuid === report.uuid}
        onClose={() => setPdfLimitReportUuid(null)}
        aria-labelledby='lightwell-coverage-pdf-too-large-title'
        ouiaId='lightwell-coverage-pdf-too-large'
      >
        <ModalHeader
          title='Package list exceeds PDF export limit'
          labelId='lightwell-coverage-pdf-too-large-title'
        />
        <ModalBody>
          <Content component='p'>
            This list exceeds the {COVERAGE_PDF_MAX_PACKAGES.toLocaleString()}-package PDF limit.
            You can export the overview as a PDF, or filter the list to{' '}
            {COVERAGE_PDF_MAX_PACKAGES.toLocaleString()} packages or fewer.
          </Content>
          <Content component='p'>To export the current package list, use CSV or JSON.</Content>
        </ModalBody>
        <ModalFooter>
          <LwButton
            variant='primary'
            ouiaId='lightwell-coverage-pdf-export-overview'
            onClick={() => {
              setPdfLimitReportUuid(null);
              void handleExport('pdf', true);
            }}
          >
            Export overview PDF
          </LwButton>
          <LwButton
            variant='secondary'
            ouiaId='lightwell-coverage-pdf-export-csv'
            onClick={() => {
              setPdfLimitReportUuid(null);
              void handleExport('csv');
            }}
          >
            Export CSV
          </LwButton>
          <LwButton
            variant='secondary'
            ouiaId='lightwell-coverage-pdf-export-json'
            onClick={() => {
              setPdfLimitReportUuid(null);
              void handleExport('json');
            }}
          >
            Export JSON
          </LwButton>
          <LwButton variant='link' onClick={() => setPdfLimitReportUuid(null)}>
            Cancel
          </LwButton>
        </ModalFooter>
      </LwModal>

      {isConfirmingDelete ? (
        <WarningModal
          isOpen
          title='Delete upload?'
          withCheckbox={false}
          confirmButtonLabel='Delete'
          confirmButtonVariant={ButtonVariant.danger}
          onConfirm={() => {
            handleDelete();
            setIsConfirmingDelete(false);
          }}
          onClose={() => setIsConfirmingDelete(false)}
          ouiaId='lightwell-coverage-delete-confirm'
        >
          {`This permanently deletes ${filename ? `"${filename}"` : 'this file'} and its analysis. This cannot be undone.`}
        </WarningModal>
      ) : null}
    </>
  );
};

export default CoverageReport;
