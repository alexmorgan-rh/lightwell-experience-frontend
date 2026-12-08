import {
  DUMMY_ANALYSIS_IMPROVEMENT,
  DUMMY_ANALYSIS_PACKAGES,
  DUMMY_ANALYSIS_REPORT,
  getDummyAnalysisPackagesList,
  isDummyAnalysis,
} from './dummyAnalysis';

const countBy = (status: string) =>
  DUMMY_ANALYSIS_PACKAGES.filter((pkg) => pkg.match_status === status).length;

describe('dummy analysis', () => {
  it('report totals match its package list', () => {
    expect(DUMMY_ANALYSIS_REPORT.total).toBe(DUMMY_ANALYSIS_PACKAGES.length);
    expect(DUMMY_ANALYSIS_REPORT.exact_matches).toBe(countBy('exact'));
    expect(DUMMY_ANALYSIS_REPORT.partial_matches).toBe(countBy('partial'));
    expect(DUMMY_ANALYSIS_REPORT.unmatched).toBe(countBy('none'));
  });

  it('ecosystem summaries add up to the report totals', () => {
    const sum = (key: 'total' | 'exact_matches' | 'partial_matches' | 'unmatched') =>
      DUMMY_ANALYSIS_REPORT.ecosystem_coverage_summary.reduce((acc, eco) => acc + eco[key], 0);
    expect(sum('total')).toBe(DUMMY_ANALYSIS_REPORT.total);
    expect(sum('exact_matches')).toBe(DUMMY_ANALYSIS_REPORT.exact_matches);
    expect(sum('partial_matches')).toBe(DUMMY_ANALYSIS_REPORT.partial_matches);
    expect(sum('unmatched')).toBe(DUMMY_ANALYSIS_REPORT.unmatched);
  });

  it('CVE summary is the sum of package CVE fixes, all on exact matches', () => {
    const severities = ['critical', 'important', 'moderate', 'low'] as const;
    for (const severity of severities) {
      const total = DUMMY_ANALYSIS_PACKAGES.reduce((acc, pkg) => acc + pkg.cve_count[severity], 0);
      expect(DUMMY_ANALYSIS_REPORT.cve_summary[severity]).toBe(total);
    }
    const withCves = DUMMY_ANALYSIS_PACKAGES.filter((pkg) =>
      severities.some((severity) => pkg.cve_count[severity] > 0),
    );
    expect(withCves.every((pkg) => pkg.match_status === 'exact')).toBe(true);
  });

  it('pages and filters the package list', () => {
    const page = getDummyAnalysisPackagesList(2, 20, {});
    expect(page.meta).toEqual({ count: 132, limit: 20, offset: 20 });
    expect(page.data).toHaveLength(20);

    const unmatched = getDummyAnalysisPackagesList(1, 50, { match_status: ['none'] });
    expect(unmatched.meta.count).toBe(16);
    expect(unmatched.data.every((pkg) => pkg.name.includes('not-in-lightwell'))).toBe(true);
  });

  it('is only used for the first Previous uploads row', () => {
    expect(isDummyAnalysis(DUMMY_ANALYSIS_REPORT.uuid)).toBe(true);
    expect(isDummyAnalysis('some-other-report')).toBe(false);
    expect(isDummyAnalysis(undefined)).toBe(false);
  });
});

describe('dummy analysis improvement', () => {
  it('names five packages that are exact matches now', () => {
    expect(DUMMY_ANALYSIS_IMPROVEMENT.newly_matched).toHaveLength(5);
    for (const name of DUMMY_ANALYSIS_IMPROVEMENT.newly_matched) {
      expect(DUMMY_ANALYSIS_PACKAGES.find((pkg) => pkg.name === name)?.match_status).toBe('exact');
    }
  });

  it('goes from 84% to 88% matched', () => {
    const { total, exact_matches, partial_matches } = DUMMY_ANALYSIS_REPORT;
    expect(Math.round((DUMMY_ANALYSIS_IMPROVEMENT.previous_matched / total) * 100)).toBe(84);
    expect(Math.round(((exact_matches + partial_matches) / total) * 100)).toBe(88);
  });
});
