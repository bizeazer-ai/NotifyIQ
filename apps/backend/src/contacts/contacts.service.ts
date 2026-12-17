import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Contact, ContactDocument } from '../database/schemas/contact.schema.js';
import { AuditLog, AuditLogDocument } from '../database/schemas/audit-log.schema.js';
import { CreateContactDto } from './dto/index.js';

/**
 * Parses RFC-4180 compliant CSV strings handling escaped quotes, commas, and multi-line fields.
 */
export function parseRfc4180Csv(csvText: string): string[][] {
  const records: string[][] = [];
  let currentRecord: string[] = [];
  let currentField = '';
  let inQuotes = false;
  let i = 0;
  const len = csvText.length;

  while (i < len) {
    const char = csvText[i];

    if (inQuotes) {
      if (char === '"') {
        if (i + 1 < len && csvText[i + 1] === '"') {
          // Escaped double-quote: "" -> "
          currentField += '"';
          i += 2;
          continue;
        } else {
          // Closing quote
          inQuotes = false;
          i++;
          continue;
        }
      } else {
        currentField += char;
        i++;
        continue;
      }
    } else {
      if (char === '"') {
        inQuotes = true;
        i++;
        continue;
      } else if (char === ',') {
        currentRecord.push(currentField.trim());
        currentField = '';
        i++;
        continue;
      } else if (char === '\r') {
        if (i + 1 < len && csvText[i + 1] === '\n') {
          i++; // Skip paired LF
        }
        currentRecord.push(currentField.trim());
        currentField = '';
        if (currentRecord.some((f) => f.length > 0)) {
          records.push(currentRecord);
        }
        currentRecord = [];
        i++;
        continue;
      } else if (char === '\n') {
        currentRecord.push(currentField.trim());
        currentField = '';
        if (currentRecord.some((f) => f.length > 0)) {
          records.push(currentRecord);
        }
        currentRecord = [];
        i++;
        continue;
      } else {
        currentField += char;
        i++;
        continue;
      }
    }
  }

  if (currentField.length > 0 || currentRecord.length > 0) {
    currentRecord.push(currentField.trim());
    if (currentRecord.some((f) => f.length > 0)) {
      records.push(currentRecord);
    }
  }

  return records;
}

import { escapeRegExp } from '../common/utils/regex.util.js';

@Injectable()
export class ContactsService {
  constructor(
    @InjectModel(Contact.name) private readonly contactModel: Model<ContactDocument>,
    @InjectModel(AuditLog.name) private readonly auditLogModel: Model<AuditLogDocument>,
  ) {}

  async getContacts(workspaceId: string, search?: string, tag?: string) {
    const query: any = { workspaceId };
    if (search) {
      const regex = new RegExp(escapeRegExp(search), 'i');
      query.$or = [{ name: regex }, { phone: regex }];
    }
    if (tag) {
      query.tags = tag;
    }

    return this.contactModel.find(query).sort({ createdAt: -1 }).exec();
  }

  async createContact(workspaceId: string, dto: CreateContactDto) {
    const rawPhone = dto.phone.trim();
    const phone = rawPhone.startsWith('+') ? rawPhone : `+${rawPhone}`;

    const existing = await this.contactModel.findOne({ workspaceId, phone });
    if (existing) {
      throw new BadRequestException(`Contact with phone ${phone} already exists in workspace`);
    }

    const contact = await this.contactModel.create({
      workspaceId,
      name: dto.name.trim(),
      phone,
      tags: dto.tags || ['Customer'],
      consentGiven: dto.consentGiven !== undefined ? dto.consentGiven : true,
    });

    return contact;
  }

  /**
   * High-throughput RFC-4180 compliant bulk CSV import using batched bulkWrite (chunks of 1,000)
   */
  async bulkImportCsv(workspaceId: string, csvContent: string) {
    if (!csvContent || !csvContent.trim()) {
      throw new BadRequestException('CSV file is empty');
    }

    const records = parseRfc4180Csv(csvContent);
    if (records.length === 0) {
      throw new BadRequestException('CSV file is empty');
    }

    const firstRow = records[0]!;
    const isHeader = firstRow.some((col) => /phone|mobile|contact|name|tag/i.test(col));
    const dataRows = isHeader ? records.slice(1) : records;

    if (dataRows.length === 0) {
      return { createdCount: 0, skippedCount: 0, totalProcessed: 0 };
    }

    let nameIdx = 0;
    let phoneIdx = 1;
    let tagIdx = 2;

    if (isHeader) {
      firstRow.forEach((col, idx) => {
        const lower = col.toLowerCase();
        if (/phone|mobile|tel|number/i.test(lower)) phoneIdx = idx;
        else if (/name|fullname|contact/i.test(lower)) nameIdx = idx;
        else if (/tag|tags|label|segment/i.test(lower)) tagIdx = idx;
      });
    }

    let createdCount = 0;
    let skippedCount = 0;
    const BATCH_SIZE = 1000;

    for (let i = 0; i < dataRows.length; i += BATCH_SIZE) {
      const batch = dataRows.slice(i, i + BATCH_SIZE);
      const bulkOps: any[] = [];
      const seenPhonesInBatch = new Set<string>();

      for (const row of batch) {
        const rawPhone = (row[phoneIdx] || '').replace(/[^\d+]/g, '');
        if (!rawPhone || rawPhone.length < 8) {
          skippedCount++;
          continue;
        }

        const phone = rawPhone.startsWith('+') ? rawPhone : `+${rawPhone}`;
        if (seenPhonesInBatch.has(phone)) {
          skippedCount++;
          continue;
        }
        seenPhonesInBatch.add(phone);

        const name = row[nameIdx] || 'Imported Contact';
        const rawTags = row[tagIdx] || 'Lead';
        const tags = rawTags
          .split(/[;,]/)
          .map((t) => t.trim())
          .filter(Boolean);

        bulkOps.push({
          updateOne: {
            filter: { workspaceId, phone },
            update: {
              $setOnInsert: {
                workspaceId,
                name,
                phone,
                tags: tags.length ? tags : ['Customer'],
                consentGiven: true,
              },
            },
            upsert: true,
          },
        });
      }

      if (bulkOps.length > 0) {
        if (typeof this.contactModel.bulkWrite === 'function') {
          const result = await this.contactModel.bulkWrite(bulkOps, { ordered: false });
          const upserted = result.upsertedCount || 0;
          const matched = result.matchedCount || 0;
          createdCount += upserted;
          skippedCount += matched;
        } else {
          for (const op of bulkOps) {
            const existing = await this.contactModel.findOne(op.updateOne.filter);
            if (!existing) {
              await this.contactModel.create(op.updateOne.update.$setOnInsert);
              createdCount++;
            } else {
              skippedCount++;
            }
          }
        }
      }
    }

    await this.auditLogModel.create({
      workspaceId,
      action: 'contact.bulk_import',
      resource: 'Contact',
      details: { createdCount, skippedCount, totalRows: dataRows.length },
    });

    return { createdCount, skippedCount, totalProcessed: dataRows.length };
  }

  /**
   * High-throughput streaming CSV export using Mongoose cursor piped directly to HTTP response
   */
  async streamContactsCsv(workspaceId: string, res: NodeJS.WritableStream): Promise<void> {
    const query = this.contactModel.find({ workspaceId }).sort({ createdAt: -1 });
    const cursor = typeof (query as any).cursor === 'function' ? (query as any).cursor() : await query;

    res.write('Name,Phone,Tags,Consent,CreatedAt\r\n');

    const escapeCsv = (str: any): string => {
      if (str === null || str === undefined) return '';
      const s = String(str);
      if (s.includes('"') || s.includes(',') || s.includes('\n') || s.includes('\r')) {
        return `"${s.replace(/"/g, '""')}"`;
      }
      return `"${s}"`;
    };

    if (cursor && Symbol.asyncIterator in cursor) {
      for await (const doc of cursor) {
        const row = `${escapeCsv(doc.name)},${escapeCsv(doc.phone)},${escapeCsv((doc.tags || []).join(';'))},${doc.consentGiven},${escapeCsv(doc.createdAt ? new Date(doc.createdAt).toISOString() : '')}\r\n`;
        if (!res.write(row)) {
          await new Promise((resolve) => res.once('drain', resolve));
        }
      }
    } else if (Array.isArray(cursor)) {
      for (const doc of cursor) {
        const row = `${escapeCsv(doc.name)},${escapeCsv(doc.phone)},${escapeCsv((doc.tags || []).join(';'))},${doc.consentGiven},${escapeCsv(doc.createdAt ? new Date(doc.createdAt).toISOString() : '')}\r\n`;
        res.write(row);
      }
    }

    res.end();
  }

  /**
   * In-memory CSV export for legacy callers
   */
  async exportContactsCsv(workspaceId: string): Promise<string> {
    const contacts = await this.contactModel.find({ workspaceId }).sort({ createdAt: -1 });

    const header = 'Name,Phone,Tags,Consent,CreatedAt\n';
    const rows = contacts.map((c) =>
      `"${c.name}","${c.phone}","${(c.tags || []).join(';')}",${c.consentGiven},"${c.createdAt}"`
    );

    return header + rows.join('\n');
  }

  async deleteContact(workspaceId: string, contactId: string) {
    const res = await this.contactModel.deleteOne({ _id: contactId, workspaceId });
    if (res.deletedCount === 0) {
      throw new NotFoundException('Contact not found');
    }
    return { success: true };
  }
}
