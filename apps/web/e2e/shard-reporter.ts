import type { FullConfig, Reporter, Suite, TestCase, TestRun } from "@playwright/test/reporter";

/**
 * Shards the run (`--shard=i/N`, CI's e2e matrix, #191) in place of Playwright's own filter.
 *
 * Playwright splits the run into consecutive runs of test groups, and a file whose tests run in
 * order (`mode: "default"`, as e2e/sitemap.spec.ts) is one group: every part of the sitemap walk
 * would land in the first shard, which would wait on it while the others finish early. Here:
 * - the tests of the `spread` projects are dealt one by one across the shards, so each shard walks
 *   its share of the sitemap (still in order, on one worker, first in its queue);
 * - every other test is dealt with its group (a file or describe that runs in order, else the
 *   test alone), each group to the shard holding the fewest tests so far, so a parallel file is
 *   spread evenly across the shards. Equal consecutive runs of tests were not equal runs of time:
 *   one shard got the hundreds of quick seo.spec.ts and search.spec.ts tests and finished in half
 *   the time of the others (#337).
 */
type Options = { spread?: readonly string[] };

export default class ShardReporter implements Reporter {
	private readonly spread: ReadonlySet<string>;

	constructor(options: Options = {}) {
		this.spread = new Set(options.spread ?? []);
	}

	printsToStdio(): boolean {
		return false;
	}

	async preprocess({
		config,
		suite,
		testRun,
	}: {
		config: FullConfig;
		suite: Suite;
		testRun: TestRun;
	}): Promise<void> {
		const shard = config.shard;
		if (!shard) return;
		testRun.skipSharding();
		const index = shard.current - 1;
		const keep = new Set<TestCase>();

		const groups: TestCase[][] = [];
		for (const project of suite.suites) {
			const tests = project.allTests();
			if (this.spread.has(project.title)) {
				tests.forEach((test, position) => {
					if (position % shard.total === index) keep.add(test);
				});
				continue;
			}
			const byKey = new Map<Suite | TestCase, TestCase[]>();
			for (const test of tests) {
				const key = groupKey(test, testRun);
				const group = byKey.get(key);
				if (group) group.push(test);
				else {
					const created = [test];
					byKey.set(key, created);
					groups.push(created);
				}
			}
		}
		for (const group of dealtShare(groups, index, shard.total)) {
			for (const test of group) keep.add(test);
		}

		for (const test of suite.allTests()) {
			if (!keep.has(test)) testRun.exclude(test);
		}
	}
}

/**
 * The group a test runs in: its outermost suite below the project that runs its tests in order
 * (a file or describe in `default` or `serial` mode), else the test alone.
 */
function groupKey(test: TestCase, testRun: TestRun): Suite | TestCase {
	let key: Suite | TestCase = test;
	for (
		let parent: Suite | undefined = test.parent;
		parent && parent.type !== "project";
		parent = parent.parent
	) {
		if (testRun.mode(parent) !== "parallel") key = parent;
	}
	return key;
}

/**
 * The groups of shard `index` (0-based) of `total`: each group in turn goes to the shard holding
 * the fewest tests that will run so far, the first one on a tie (skipped tests do not count unless
 * all are). Every shard deals the same list the same way, so each group runs in exactly one.
 */
function dealtShare(groups: TestCase[][], index: number, total: number): TestCase[][] {
	const active = groups.map((group) => group.filter((t) => t.expectedStatus !== "skipped").length);
	const sizes = active.some(Boolean) ? active : groups.map((group) => group.length);
	const loads = new Array<number>(total).fill(0);
	const mine: TestCase[][] = [];
	groups.forEach((group, i) => {
		let lightest = 0;
		for (let shard = 1; shard < total; shard++) {
			if ((loads[shard] ?? 0) < (loads[lightest] ?? 0)) lightest = shard;
		}
		loads[lightest] = (loads[lightest] ?? 0) + (sizes[i] ?? 0);
		if (lightest === index) mine.push(group);
	});
	return mine;
}
