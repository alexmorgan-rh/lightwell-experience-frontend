import { useEffect, useRef, useState } from 'react';
import {
  useCreateCoverageReportMutation,
  useCoverageReportQuery,
} from 'services/Lightwell/CoverageReportsQueries';
import { validateManifestFile, getMaxFileSizeMB, toBytes } from '../utils/validateManifestFile';
import { LIGHTWELL_LENS_CATALOG_SOURCE, LIGHTWELL_LENS_USE_MOCK } from 'Pages/Lightwell/constants';
import { MOCK_UPLOAD } from '../../mockCoverageAnalysis';
import type { ManifestUploadCardProps } from '../components/ManifestUploadCard';
import { apiError, taskError, timeoutError, type ProcessError } from '../utils/errors';
import { useLightwellNavigateTo } from 'Hooks/Lightwell/navigation/useLightwellNavigateTo';
import { useSaveUploadMutation } from './usePreviousUploads';

export type ProcessStep = 'select' | 'uploading' | 'analyzing' | 'complete' | 'error';

const POLLING_RETRY_LIMIT = 40;

type UseManifestUploadOptions = {
  /**
   * "Keep file and track improvements" (LWLP-5316): save (track) the report as soon
   * as its analysis completes, so the user lands on an already-tracked analysis.
   */
  trackOnUpload?: boolean;
};

export const useManifestUpload = ({ trackOnUpload = false }: UseManifestUploadOptions = {}) => {
  if (LIGHTWELL_LENS_USE_MOCK) return MOCK_UPLOAD;

  const [step, setStep] = useState<ProcessStep>('select');
  const [file, setFile] = useState<File | undefined>();
  const [reportUUID, setReportUUID] = useState('');
  const [fileError, setFileError] = useState<string | undefined>();
  const [processError, setProcessError] = useState<ProcessError | undefined>();
  const [pollCount, setPollCount] = useState(0);
  const [filename, setFilename] = useState<string | undefined>();
  const { navigateToLensReport } = useLightwellNavigateTo();

  const createReport = useCreateCoverageReportMutation();
  const saveUpload = useSaveUploadMutation();
  // Read at completion time (the user may flip the switch mid-analysis) without
  // re-running the navigation effect.
  const trackOnUploadRef = useRef(trackOnUpload);
  trackOnUploadRef.current = trackOnUpload;
  const hasNavigatedRef = useRef(false);

  const shouldPoll = step === 'analyzing' && !!reportUUID;
  const isPolling = shouldPoll && pollCount <= POLLING_RETRY_LIMIT;
  const { data: report, isError: isFetchError } = useCoverageReportQuery(reportUUID, isPolling);

  useEffect(() => {
    if (!shouldPoll || !report) return;

    setPollCount((count) => count + 1);

    if (report.status === 'completed') {
      setStep('complete');
      return;
    }

    if (report.status === 'failed') {
      setProcessError(taskError(report.analysis_task_error));
      setStep('error');
    }
  }, [report, shouldPoll]);

  useEffect(() => {
    if (step !== 'complete' || !reportUUID || !filename || hasNavigatedRef.current) return;
    hasNavigatedRef.current = true;

    // `isNewUpload` lets the report offer tracking (LWLP-5316) — unless the user
    // already chose "Keep file and track improvements", in which case save first so
    // the report opens tracked. A failed save just leaves it untracked, and the
    // report's own offer covers that.
    const openReport = () =>
      navigateToLensReport(reportUUID, { state: { filename, isNewUpload: true } });
    if (trackOnUploadRef.current) {
      saveUpload
        .mutateAsync(reportUUID)
        .catch(() => undefined)
        .finally(openReport);
    } else {
      openReport();
    }
  }, [step, reportUUID, filename, navigateToLensReport, saveUpload]);

  useEffect(() => {
    if (!shouldPoll) return;

    if (pollCount > POLLING_RETRY_LIMIT) {
      setProcessError(timeoutError());
      setStep('error');
      return;
    }

    if (isFetchError) {
      setProcessError(apiError('fetch'));
      setStep('error');
    }
  }, [pollCount, isFetchError, shouldPoll]);

  // Uses dropzoneProps.onDropAccepted instead of onFileInputChange to avoid a PF bug
  // where onFileInputChange fires twice when selecting a file via the browser dialog
  const handleFileAccepted = (acceptedFiles: File[]) => {
    const selectedFile = acceptedFiles[0];
    const limitMB = getMaxFileSizeMB(selectedFile.name);

    if (selectedFile.size > toBytes(limitMB)) {
      setFileError(`File exceeds the ${limitMB} MB size limit. Please try a smaller file.`);
      setFile(selectedFile);
      return;
    }

    if (!validateManifestFile(selectedFile)) {
      setFileError('Could not detect format. Please check your file.');
      setFile(selectedFile);
      return;
    }

    setFileError(undefined);
    setFile(selectedFile);
    setProcessError(undefined);
    setFilename(selectedFile.name);
    setStep('uploading');

    createReport.mutate(
      { file: selectedFile, catalog_source: LIGHTWELL_LENS_CATALOG_SOURCE },
      {
        onSuccess: (data) => {
          setPollCount(0);
          setReportUUID(data.uuid);
          setStep('analyzing');
        },
        onError: () => {
          setProcessError(apiError('upload'));
          setStep('error');
        },
      },
    );
  };

  const handleRetry = () => {
    hasNavigatedRef.current = false;
    setStep('select');
    setFile(undefined);
    setReportUUID('');
    setFileError(undefined);
    setProcessError(undefined);
    setPollCount(0);
    setFilename(undefined);
  };

  const uploadProps: ManifestUploadCardProps = {
    file,
    fileError,
    processError,
    step: step === 'complete' ? 'analyzing' : step,
    reportUUID,
    onDropAccepted: handleFileAccepted,
    onRetry: handleRetry,
  };

  return { uploadProps };
};
