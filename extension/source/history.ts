import * as fs from 'node:fs';
import {dirname, join} from 'node:path';
import git from 'isomorphic-git';

export type SnapshotTrigger = 'open' | 'axelor-save' | 'remote-save' | 'before-destructive' | 'restore';

export interface SnapshotMeta {
	trigger: SnapshotTrigger;
	version?: number;
	origin?: string;
}

export interface HistoryEntry {
	oid: string;
	date: Date;
	message: string;
}

const author = {name: 'axelor-bridge', email: 'axelor-bridge@localhost'};

/** Per-file git history in `dir`. No VS Code dependency. */
export class History {
	private ready: Promise<void> | undefined;

	constructor(private readonly dir: string) {}

	private init(): Promise<void> {
		this.ready ??= (async () => {
			await fs.promises.mkdir(this.dir, {recursive: true});
			if (!fs.existsSync(join(this.dir, '.git'))) {
				await git.init({fs, dir: this.dir, defaultBranch: 'main'});
			}
		})();
		return this.ready;
	}

	async snapshot(relPath: string, text: string, meta: SnapshotMeta): Promise<string | undefined> {
		await this.init();
		const latest = (await this.list(relPath))[0];
		if (latest && (await this.read(relPath, latest.oid)) === text) {
			return undefined;
		}
		const abs = join(this.dir, relPath);
		await fs.promises.mkdir(dirname(abs), {recursive: true});
		await fs.promises.writeFile(abs, text, 'utf8');
		await git.add({fs, dir: this.dir, filepath: relPath});
		const message = `${meta.trigger} ${meta.origin ?? ''} ${relPath} v${meta.version ?? ''}`;
		return git.commit({fs, dir: this.dir, message, author, committer: author});
	}

	async list(relPath: string): Promise<HistoryEntry[]> {
		await this.init();
		let commits;
		try {
			commits = await git.log({fs, dir: this.dir, filepath: relPath});
		} catch (e) {
			if ((e as {code?: string}).code === 'NotFoundError') {
				return [];
			}
			throw e;
		}
		return commits.map((c) => ({
			oid: c.oid,
			date: new Date(c.commit.committer.timestamp * 1000),
			message: c.commit.message.trim(),
		}));
	}

	async read(relPath: string, oid: string): Promise<string> {
		await this.init();
		const {blob} = await git.readBlob({fs, dir: this.dir, oid, filepath: relPath});
		return Buffer.from(blob).toString('utf8');
	}
}
