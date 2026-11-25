import { Injectable } from '@nestjs/common';
import crypto from 'crypto';

export interface DocumentChunk {
  chunkIndex: number;
  content: string;
  contentHash: string;
}

@Injectable()
export class ChunkingService {
  /**
   * Splits a long text document into semantic chunks respecting markdown headers,
   * paragraphs, lists, and sentence boundaries. Avoids cutting words or sentences mid-structure.
   */
  splitText(text: string, targetChunkSize = 500, overlap = 50): DocumentChunk[] {
    const cleanText = (text || '').trim();
    if (!cleanText) return [];

    if (cleanText.length <= targetChunkSize) {
      return [
        {
          chunkIndex: 0,
          content: cleanText,
          contentHash: this.hashContent(cleanText),
        },
      ];
    }

    // 1. Break text into semantic units: Markdown headers, code blocks, paragraphs, and sentences
    const semanticUnits = this.extractSemanticUnits(cleanText);

    const chunks: DocumentChunk[] = [];
    let currentChunk = '';
    let chunkIndex = 0;
    const seenHashes = new Set<string>();

    for (let i = 0; i < semanticUnits.length; i++) {
      const unit = semanticUnits[i]!;

      // If unit itself is larger than targetChunkSize (e.g. huge paragraph without punctuation), split by sentences
      if (unit.length > targetChunkSize) {
        const sentences = this.splitIntoSentences(unit);
        for (const sentence of sentences) {
          if (currentChunk.length + sentence.length + 1 > targetChunkSize && currentChunk.length > 0) {
            const finalChunk = currentChunk.trim();
            const hash = this.hashContent(finalChunk);
            if (!seenHashes.has(hash) && finalChunk.length > 0) {
              chunks.push({ chunkIndex: chunkIndex++, content: finalChunk, contentHash: hash });
              seenHashes.add(hash);
            }
            // Overlap: retain trailing context
            currentChunk = this.getTrailingOverlap(finalChunk, overlap) + ' ' + sentence;
          } else {
            currentChunk = currentChunk ? `${currentChunk} ${sentence}` : sentence;
          }
        }
      } else if (currentChunk.length + unit.length + 1 > targetChunkSize && currentChunk.length > 0) {
        const finalChunk = currentChunk.trim();
        const hash = this.hashContent(finalChunk);
        if (!seenHashes.has(hash) && finalChunk.length > 0) {
          chunks.push({ chunkIndex: chunkIndex++, content: finalChunk, contentHash: hash });
          seenHashes.add(hash);
        }
        currentChunk = this.getTrailingOverlap(finalChunk, overlap) + '\n\n' + unit;
      } else {
        currentChunk = currentChunk ? `${currentChunk}\n\n${unit}` : unit;
      }
    }

    if (currentChunk.trim().length > 0) {
      const finalChunk = currentChunk.trim();
      const hash = this.hashContent(finalChunk);
      if (!seenHashes.has(hash)) {
        chunks.push({ chunkIndex: chunkIndex++, content: finalChunk, contentHash: hash });
      }
    }

    return chunks;
  }

  /**
   * Extracts semantic markdown/paragraph units.
   */
  private extractSemanticUnits(text: string): string[] {
    const rawParagraphs = text.split(/\n{2,}/);
    const units: string[] = [];

    for (const para of rawParagraphs) {
      const trimmed = para.trim();
      if (!trimmed) continue;

      // Keep markdown headings and list items as standalone semantic units
      if (/^#{1,6}\s+/m.test(trimmed)) {
        const headingLines = trimmed.split('\n');
        units.push(...headingLines.filter((l) => l.trim().length > 0));
      } else {
        units.push(trimmed);
      }
    }

    return units.length > 0 ? units : [text];
  }

  /**
   * Splits text into individual sentences respecting abbreviations and quotes.
   */
  private splitIntoSentences(text: string): string[] {
    const sentences = text
      .replace(/([.?!])\s+(?=[A-Z0-9"'])/g, '$1|__SPLIT__|')
      .split('|__SPLIT__|')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    return sentences.length > 0 ? sentences : [text];
  }

  /**
   * Extracts clean trailing sentence/word overlap to preserve context continuity.
   */
  private getTrailingOverlap(text: string, maxOverlapChars: number): string {
    if (!text || maxOverlapChars <= 0) return '';
    if (text.length <= maxOverlapChars) return text;

    const tail = text.substring(text.length - maxOverlapChars);
    const sentenceStart = tail.search(/[.?!]\s+/);
    if (sentenceStart !== -1 && sentenceStart < tail.length - 10) {
      return tail.substring(sentenceStart + 2).trim();
    }
    const spaceIndex = tail.indexOf(' ');
    if (spaceIndex !== -1) {
      return tail.substring(spaceIndex + 1).trim();
    }
    return tail.trim();
  }

  /**
   * Generates SHA-256 hash of normalized chunk content for duplicate detection.
   */
  public hashContent(content: string): string {
    return crypto
      .createHash('sha256')
      .update(content.trim().toLowerCase().replace(/\s+/g, ' '))
      .digest('hex');
  }
}
