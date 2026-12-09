import { renderHook, waitFor } from '@testing-library/react';

import { ReactQueryTestWrapper } from 'testingHelpers';
import { usePreviousUploadsQuery } from './usePreviousUploads';

describe('usePreviousUploadsQuery (mock)', () => {
  it('lists improved files first, then newest first, when no sort is chosen', async () => {
    const { result } = renderHook(() => usePreviousUploadsQuery(1, 20), {
      wrapper: ReactQueryTestWrapper,
    });
    await waitFor(() => expect(result.current.data).toBeDefined());

    const uploads = result.current.data!.data;
    const improved = uploads.filter((upload) => upload.coverage_improved);
    expect(improved.length).toBeGreaterThan(0);
    // Every improved file comes before every other file…
    expect(uploads.slice(0, improved.length).every((upload) => upload.coverage_improved)).toBe(
      true,
    );
    // …and within each group, newest upload first.
    for (const group of [improved, uploads.slice(improved.length)]) {
      const dates = group.map((upload) => upload.created_at);
      expect(dates).toEqual([...dates].sort().reverse());
    }
  });

  it('uses the chosen sort instead of the default order', async () => {
    const { result } = renderHook(
      () => usePreviousUploadsQuery(1, 20, { sortBy: 'filename', sortDirection: 'asc' }),
      { wrapper: ReactQueryTestWrapper },
    );
    await waitFor(() => expect(result.current.data).toBeDefined());

    const names = result.current.data!.data.map((upload) => upload.filename.toLowerCase());
    expect(names).toEqual([...names].sort());
  });
});
