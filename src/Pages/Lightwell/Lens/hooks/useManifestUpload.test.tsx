import { act, renderHook, waitFor } from '@testing-library/react';

import { useManifestUpload } from './useManifestUpload';

const mockCreate = jest.fn();
let mockReport: { status: string } | undefined;
jest.mock('services/Lightwell/CoverageReportsQueries', () => ({
  useCreateCoverageReportMutation: () => ({ mutate: mockCreate }),
  useCoverageReportQuery: () => ({ data: mockReport, isError: false }),
}));

const mockNavigateToLensReport = jest.fn();
jest.mock('Hooks/Lightwell/navigation/useLightwellNavigateTo', () => ({
  useLightwellNavigateTo: () => ({ navigateToLensReport: mockNavigateToLensReport }),
}));

const mockSave = jest.fn();
jest.mock('./usePreviousUploads', () => ({
  useSaveUploadMutation: () => ({ mutateAsync: mockSave }),
}));

jest.mock('../utils/validateManifestFile', () => ({
  validateManifestFile: () => true,
  getMaxFileSizeMB: () => 10,
  toBytes: (mb: number) => mb * 1024 * 1024,
}));

const pom = new File(['<project/>'], 'payments-pom.xml', { type: 'text/xml' });

/** Upload a file and let the (mocked) analysis complete. */
const uploadAndComplete = (trackOnUpload: boolean) => {
  mockCreate.mockImplementation((_vars, { onSuccess }) => onSuccess({ uuid: 'report-1' }));
  const hook = renderHook(({ track }) => useManifestUpload({ trackOnUpload: track }), {
    initialProps: { track: trackOnUpload },
  });
  act(() => hook.result.current.uploadProps.onDropAccepted([pom]));
  mockReport = { status: 'completed' };
  hook.rerender({ track: trackOnUpload });
  return hook;
};

describe('useManifestUpload — keep and track on upload', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockReport = undefined;
  });

  it('opens the report straight away when tracking is off', async () => {
    uploadAndComplete(false);

    await waitFor(() =>
      expect(mockNavigateToLensReport).toHaveBeenCalledWith('report-1', {
        state: { filename: 'payments-pom.xml', isNewUpload: true },
      }),
    );
    expect(mockSave).not.toHaveBeenCalled();
  });

  it('saves the report before opening it when tracking is on', async () => {
    let resolveSave: () => void = () => undefined;
    mockSave.mockReturnValue(new Promise<void>((resolve) => (resolveSave = resolve)));
    uploadAndComplete(true);

    await waitFor(() => expect(mockSave).toHaveBeenCalledWith('report-1'));
    expect(mockNavigateToLensReport).not.toHaveBeenCalled();

    await act(async () => resolveSave());
    expect(mockNavigateToLensReport).toHaveBeenCalledTimes(1);
  });

  it('still opens the report if saving fails', async () => {
    mockSave.mockRejectedValue(new Error('nope'));
    uploadAndComplete(true);

    await waitFor(() => expect(mockNavigateToLensReport).toHaveBeenCalledTimes(1));
  });
});
