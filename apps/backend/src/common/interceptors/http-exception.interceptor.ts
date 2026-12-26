// apps/backend/src/common/filters/http-exception.filter.ts
import { ExceptionFilter, Catch, ArgumentsHost, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { Request, Response } from 'express';
import { IApiErrorResponse } from '../interfaces/api-response-interfaces';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';

const getFrontendIndexPath = (): string | null => {
  const candidatePaths = [
    resolve(process.cwd(), 'apps/frontend/dist/index.html'),
    resolve(process.cwd(), '../frontend/dist/index.html'),
    resolve(__dirname, '../../../../apps/frontend/dist/index.html'),
    resolve(__dirname, '../../../frontend/dist/index.html'),
  ];
  return candidatePaths.find((p) => existsSync(p)) || null;
};

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();
    const startTime = (request as any).startTime || Date.now();

    let statusCode = HttpStatus.INTERNAL_SERVER_ERROR;
    let message: string | string[] = 'Internal server error';
    let error = 'InternalServerError';
    let extraFields: Record<string, any> = {};

    // Handle explicit NestJS HttpExceptions (e.g. BadRequestException, NotFoundException, ConflictException)
    if (exception instanceof HttpException) {
      statusCode = exception.getStatus();
      const resBody = exception.getResponse() as any;

      if (typeof resBody === 'object' && resBody !== null) {
        message = resBody.message || exception.message;
        error = resBody.error || exception.name;
        // Preserve any custom payload properties (e.g. workspaces, details, metadata)
        const { message: _m, error: _e, statusCode: _s, ...rest } = resBody;
        extraFields = rest;
      } else {
        message = resBody || exception.message;
        error = exception.name;
      }

      // SPA Fallback: If 404 on a non-API GET request, serve frontend index.html for client-side routing
      if (
        statusCode === HttpStatus.NOT_FOUND &&
        request.method === 'GET' &&
        !request.url.startsWith('/api') &&
        !request.url.startsWith('/admin')
      ) {
        const indexPath = getFrontendIndexPath();
        if (indexPath) {
          return response.sendFile(indexPath);
        }
      }
    } 
    // Handle Payload / Entity Too Large (413) from body-parser, multer, or raw-body
    else if (
      (exception as any)?.type === 'entity.too.large' ||
      (exception as any)?.status === 413 ||
      (exception as any)?.statusCode === 413 ||
      (exception as any)?.name === 'PayloadTooLargeError' ||
      ((exception as any)?.message && typeof (exception as any).message === 'string' && (exception as any).message.toLowerCase().includes('entity too large'))
    ) {
      statusCode = HttpStatus.PAYLOAD_TOO_LARGE;
      error = 'PayloadTooLargeError';
      message = 'Uploaded payload or file exceeds the allowed size limit. WhatsApp limits: 5MB for images, 16MB for audio/video, 25MB for documents.';
      this.logger.warn(`413 Payload Too Large on ${request.method} ${request.url}: ${(exception as any)?.message || 'Limit exceeded'}`);
    }
    // Example: Cleanly catch validation errors or unexpected operational failures
    else if (exception instanceof Error) {
      this.logger.error(`Unhandled Runtime Exception on ${request.method} ${request.url}: ${exception.message}`, exception.stack);
      
      message = exception.message;
      error = exception.name;
    }

    const errorPayload: IApiErrorResponse & Record<string, any> = {
      ...extraFields,
      success: false,
      statusCode,
      message,
      error,
      path: request.url,
      timestamp: new Date().toISOString(),
      executionTimems: Date.now() - startTime || 0,
    };

    response.status(statusCode).json(errorPayload);
  }
}
