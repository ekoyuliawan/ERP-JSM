import { filenameOf } from '../download';
import { type ApiResult, unwrap } from './errors';

/** A file the server builds, named as the server names it. */
export interface ReportFile {
  blob: Blob;
  filename: string;
}

/** The file of an export answer, or the failure the UI reacts to. */
export function reportFile(result: ApiResult<Blob>, fallback: string): ReportFile {
  return {
    blob: unwrap(result, `ekspor ${fallback}`),
    filename: filenameOf(result.response.headers.get('Content-Disposition'), fallback),
  };
}
