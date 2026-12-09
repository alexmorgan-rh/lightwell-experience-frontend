import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type { Meta } from 'services/Lightwell/types';

// ─── MOCK DATA — LWLP-5316 ───────────────────────────────────────────────────
// The backend has no endpoint yet to list or delete a user's Lens uploads, and
// coverage reports don't store the uploaded file name. Until it does, this hook
// serves an in-memory list so the "Previous uploads" table can be designed and
// reviewed. Swap the `mock*` functions for real calls in
// `services/Lightwell/CoverageReportsApi.ts` once the endpoints land; the types
// below are the proposed response contract.
// ─────────────────────────────────────────────────────────────────────────────

/**
 * One row of the proposed `GET /coverage_reports/` list response. The list only
 * returns completed analyses; reports still running or that errored are left out.
 */
export type CoverageUpload = {
  uuid: string;
  filename: string;
  created_at: string;
  /** When the daily re-analysis last ran for this file (LWLP-5316, 2026-12-07 call). */
  last_analyzed_at: string;
  exact_matches: number;
  partial_matches: number;
  total: number;
  /** Match coverage has gone up since this upload was last viewed or notified about. */
  coverage_improved: boolean;
  /**
   * Saved for tracking. Tracking = coverage emails; to stop, the user deletes the
   * file. Fresh uploads start untracked until the user saves them (LWLP-5316,
   * 2026-12-07 call).
   */
  is_tracked: boolean;
};

export type CoverageUploadsListResponse = {
  data: CoverageUpload[];
  meta: Meta;
};

export const PREVIOUS_UPLOADS_KEY = 'LENS_PREVIOUS_UPLOADS_KEY';

const MOCK_LATENCY_MS = 300;

let mockUploads: CoverageUpload[] = [
  {
    uuid: '6f1c2a9e-0b7d-4e41-9a53-1d2f8c7b6a01',
    filename: 'payments-service-pom.xml',
    created_at: '2026-11-30T15:42:00Z',
    last_analyzed_at: '2026-12-08T06:00:00Z',
    // Matches mocks/dummyAnalysis.ts, which "View analysis" opens for this row.
    exact_matches: 99,
    partial_matches: 17,
    total: 132,
    coverage_improved: true,
    is_tracked: true,
  },
  {
    uuid: '6f1c2a9e-0b7d-4e41-9a53-1d2f8c7b6a02',
    filename: 'customer-portal.cdx.json',
    created_at: '2026-11-27T09:10:00Z',
    last_analyzed_at: '2026-12-08T06:00:00Z',
    exact_matches: 212,
    partial_matches: 141,
    total: 418,
    coverage_improved: false,
    is_tracked: true,
  },
  {
    uuid: '6f1c2a9e-0b7d-4e41-9a53-1d2f8c7b6a03',
    filename: 'data-pipeline-requirements.txt',
    created_at: '2026-11-24T18:03:00Z',
    last_analyzed_at: '2026-12-08T06:00:00Z',
    exact_matches: 41,
    partial_matches: 9,
    total: 57,
    coverage_improved: true,
    is_tracked: true,
  },
  {
    uuid: '6f1c2a9e-0b7d-4e41-9a53-1d2f8c7b6a04',
    filename: 'inventory-api-pom.xml',
    created_at: '2026-11-19T11:27:00Z',
    last_analyzed_at: '2026-12-08T06:00:00Z',
    exact_matches: 3,
    partial_matches: 4,
    total: 61,
    coverage_improved: false,
    is_tracked: true,
  },
  {
    uuid: '6f1c2a9e-0b7d-4e41-9a53-1d2f8c7b6a05',
    filename: 'legacy-monolith.spdx.json',
    created_at: '2026-11-12T14:55:00Z',
    last_analyzed_at: '2026-12-08T06:00:00Z',
    exact_matches: 380,
    partial_matches: 512,
    total: 1204,
    coverage_improved: false,
    is_tracked: true,
  },
];

const delay = () => new Promise((resolve) => setTimeout(resolve, MOCK_LATENCY_MS));

export type CoverageUploadsSortBy =
  'filename' | 'created_at' | 'last_analyzed_at' | 'match' | 'covered' | 'exact' | 'partial';

/**
 * Proposed list query: `?search=&sort_by=&sort_direction=&offset=&limit=`. With no
 * `sort_by`, the default order is improved files first, then newest upload first.
 */
export type CoverageUploadsListParams = {
  search?: string;
  sortBy?: CoverageUploadsSortBy;
  sortDirection?: 'asc' | 'desc';
};

const matchRatio = (upload: CoverageUpload) =>
  upload.total > 0 ? (upload.exact_matches + upload.partial_matches) / upload.total : 0;

const SORT_KEYS: Record<CoverageUploadsSortBy, (upload: CoverageUpload) => string | number> = {
  filename: (upload) => upload.filename.toLowerCase(),
  created_at: (upload) => upload.created_at,
  last_analyzed_at: (upload) => upload.last_analyzed_at,
  match: matchRatio,
  covered: (upload) => upload.exact_matches + upload.partial_matches,
  exact: (upload) => upload.exact_matches,
  partial: (upload) => upload.partial_matches,
};

const mockListUploads = async (
  page: number,
  limit: number,
  { search, sortBy, sortDirection = 'asc' }: CoverageUploadsListParams = {},
): Promise<CoverageUploadsListResponse> => {
  await delay();
  const term = search?.trim().toLowerCase();
  const filtered = term
    ? mockUploads.filter((upload) => upload.filename.toLowerCase().includes(term))
    : mockUploads;
  // Default order (no sort chosen): improved files first, then newest upload first.
  const byDefault = (a: CoverageUpload, b: CoverageUpload) =>
    Number(b.coverage_improved) - Number(a.coverage_improved) ||
    b.created_at.localeCompare(a.created_at);
  const sorted = sortBy
    ? [...filtered].sort((a, b) => {
        const [x, y] = [SORT_KEYS[sortBy](a), SORT_KEYS[sortBy](b)];
        const cmp = x < y ? -1 : x > y ? 1 : 0;
        return sortDirection === 'asc' ? cmp : -cmp;
      })
    : [...filtered].sort(byDefault);
  const offset = (page - 1) * limit;
  return {
    data: sorted.slice(offset, offset + limit),
    meta: { count: filtered.length, limit, offset },
  };
};

const mockDeleteUpload = async (uuid: string): Promise<void> => {
  await delay();
  mockTrackedOverrides[uuid] = false;
  mockUploads = mockUploads.filter((upload) => upload.uuid !== uuid);
};

// Fresh uploads aren't in `mockUploads`, so their tracked state lives here.
const mockTrackedOverrides: Record<string, boolean> = {};

const mockGetTracked = async (uuid: string): Promise<boolean> => {
  await delay();
  return (
    mockTrackedOverrides[uuid] ??
    mockUploads.find((upload) => upload.uuid === uuid)?.is_tracked ??
    false // untracked until the user saves it
  );
};

const mockSaveUpload = async (uuid: string): Promise<void> => {
  await delay();
  mockTrackedOverrides[uuid] = true;
  mockUploads = mockUploads.map((upload) =>
    upload.uuid === uuid ? { ...upload, is_tracked: true } : upload,
  );
};

export const usePreviousUploadsQuery = (
  page: number,
  perPage: number,
  params: CoverageUploadsListParams = {},
) =>
  useQuery({
    queryKey: [PREVIOUS_UPLOADS_KEY, page, perPage, params],
    queryFn: () => mockListUploads(page, perPage, params),
    placeholderData: keepPreviousData,
  });

export const useDeletePreviousUploadMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: mockDeleteUpload,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [PREVIOUS_UPLOADS_KEY] }),
  });
};

/** Whether one upload is tracked — shared by the analysis page actions and alert. */
export const useUploadTrackedQuery = (uuid: string | undefined) =>
  useQuery({
    // Nested under PREVIOUS_UPLOADS_KEY so mutations' invalidation refreshes it too.
    queryKey: [PREVIOUS_UPLOADS_KEY, 'tracked', uuid],
    queryFn: () => mockGetTracked(uuid ?? ''),
    enabled: !!uuid,
  });

/** Save (track) an upload. Deleting it is how tracking stops. */
export const useSaveUploadMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: mockSaveUpload,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [PREVIOUS_UPLOADS_KEY] }),
  });
};
