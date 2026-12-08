import { useLocation } from 'react-router-dom';
import { useCoverageReportQuery } from 'services/Lightwell/CoverageReportsQueries';
import type { CompletedCoverageReport } from 'services/Lightwell/CoverageReportsApi';
import { useLightwellNavigateTo } from 'Hooks/Lightwell/navigation/useLightwellNavigateTo';
import { LIGHTWELL_LENS_USE_MOCK } from 'Pages/Lightwell/constants';
import { MOCK_REPORT_VIEW } from '../../mockCoverageAnalysis';
import {
  DUMMY_ANALYSIS_FILENAME,
  DUMMY_ANALYSIS_IMPROVEMENT,
  DUMMY_ANALYSIS_REPORT,
  isDummyAnalysis,
  type CoverageImprovement,
} from '../mocks/dummyAnalysis';

export const useCoverageReport = (reportUUID: string | undefined) => {
  if (LIGHTWELL_LENS_USE_MOCK) {
    return {
      ...MOCK_REPORT_VIEW,
      improvement: undefined as CoverageImprovement | undefined,
      isNewUpload: false,
    };
  }

  const { navigateToLens } = useLightwellNavigateTo();
  const location = useLocation();
  const locationState = location.state as { filename?: string; isNewUpload?: boolean } | null;
  const filename = locationState?.filename;
  // True only when the upload flow just navigated here (see useManifestUpload).
  const isNewUpload = !!locationState?.isNewUpload;

  // The dummy analysis (LWLP-5316 design review) never hits the API: an empty uuid
  // disables the query, so there's no 404 or error toast for its made-up id.
  const isDummy = isDummyAnalysis(reportUUID);
  const { data, isLoading, isError, error } = useCoverageReportQuery(
    isDummy ? '' : (reportUUID ?? ''),
    false,
  );

  const report: CompletedCoverageReport | undefined =
    data && data.status === 'completed' ? data : undefined;

  const startOver = () => navigateToLens();

  if (isDummy) {
    return {
      filename: DUMMY_ANALYSIS_FILENAME,
      report: DUMMY_ANALYSIS_REPORT,
      improvement: DUMMY_ANALYSIS_IMPROVEMENT as CoverageImprovement | undefined,
      isNewUpload,
      isLoading: false,
      isError: false,
      error: null,
      startOver,
    };
  }

  return {
    filename,
    report,
    // No backend source yet for "what changed since the last update".
    improvement: undefined as CoverageImprovement | undefined,
    isNewUpload,
    isLoading,
    isError,
    error,
    startOver,
  };
};
