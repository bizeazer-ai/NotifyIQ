import { ChunkingService } from './chunking.service.js';

describe('ChunkingService', () => {
  let service: ChunkingService;

  beforeEach(() => {
    service = new ChunkingService();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('splitText', () => {
    it('should return empty array for empty or whitespace-only string', () => {
      expect(service.splitText('')).toEqual([]);
      expect(service.splitText('   \n\t  ')).toEqual([]);
    });

    it('should return a single chunk with contentHash if text length <= targetChunkSize', () => {
      const shortText = 'This is a short knowledge base document.';
      const result = service.splitText(shortText, 500, 50);

      expect(result).toHaveLength(1);
      expect(result[0]).toEqual({
        chunkIndex: 0,
        content: shortText,
        contentHash: service.hashContent(shortText),
      });
    });

    it('should split multi-paragraph text into semantic chunks', () => {
      const paragraph1 = 'NotifyIQ is an enterprise WhatsApp automation platform that empowers businesses to engage leads.';
      const paragraph2 = 'It routes customer queries and triggers multi-step broadcast questionnaire flows with state machines.';
      const paragraph3 = 'Granular RBAC permissions ensure secure access across owners, admins, agents, and viewers.';
      const fullText = `${paragraph1}\n\n${paragraph2}\n\n${paragraph3}`;

      const result = service.splitText(fullText, 120, 20);

      expect(result.length).toBeGreaterThan(1);
      result.forEach((chunk, idx) => {
        expect(chunk.chunkIndex).toBe(idx);
        expect(chunk.content.length).toBeGreaterThan(0);
        expect(chunk.contentHash).toBeDefined();
      });
    });

    it('should split on sentence boundaries when paragraph exceeds targetChunkSize', () => {
      const sentences = [
        'Welcome to NotifyIQ customer support.',
        'We provide automated responses for common inquiries.',
        'You can also speak with a live support representative.',
        'Our agents are available Monday to Friday from 9 AM to 6 PM IST.',
        'For urgent billing concerns, please check the settings invoice tab.',
      ].join(' ');

      const result = service.splitText(sentences, 100, 20);

      expect(result.length).toBeGreaterThan(1);
      result.forEach((chunk) => {
        expect(chunk.content).toBeDefined();
        expect(chunk.contentHash).toBeDefined();
      });
    });

    it('should deduplicate chunks with identical normalized content', () => {
      const duplicated = 'Identical announcement sentence.\n\nIdentical announcement sentence.';
      const result = service.splitText(duplicated, 30, 0);

      // Should only contain 1 unique chunk due to hash deduplication
      expect(result).toHaveLength(1);
    });

    it('should handle markdown headers and list formatting cleanly', () => {
      const markdown = `
# Customer Support Policy
## Operating Hours
Our support team is available Monday through Friday from 9 AM to 6 PM IST.

## Escalation Matrix
- Level 1: Automated bot triage and FAQ matching
- Level 2: Human agent intervention
- Level 3: Engineering and account executive escalation
      `.trim();

      const result = service.splitText(markdown, 150, 30);
      expect(result.length).toBeGreaterThanOrEqual(1);
      expect(result[0].content).toContain('# Customer Support Policy');
      result.forEach((chunk) => {
        expect(chunk.contentHash).toBe(service.hashContent(chunk.content));
      });
    });
  });

  describe('hashContent', () => {
    it('should generate consistent sha256 hashes ignoring surrounding whitespace and case', () => {
      const hash1 = service.hashContent('Hello World');
      const hash2 = service.hashContent('  hello   world  ');
      expect(hash1).toBe(hash2);
      expect(hash1).toHaveLength(64);
    });
  });
});
