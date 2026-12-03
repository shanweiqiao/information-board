import citationIndex from '../../../../data/reader-paper-index.json';

export function GET() {
  return Response.json(citationIndex);
}
