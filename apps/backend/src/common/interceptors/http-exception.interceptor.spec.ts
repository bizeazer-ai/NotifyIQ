import { HttpStatus, ConflictException, NotFoundException } from '@nestjs/common';
import { GlobalExceptionFilter } from './http-exception.interceptor';

describe('GlobalExceptionFilter', () => {
  let filter: GlobalExceptionFilter;
  let mockResponse: any;
  let mockRequest: any;
  let mockArgumentsHost: any;

  beforeEach(() => {
    filter = new GlobalExceptionFilter();
    mockResponse = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
      sendFile: jest.fn().mockReturnThis(),
    };
    mockRequest = {
      url: '/api/auth/login',
      method: 'POST',
      startTime: Date.now(),
    };
    mockArgumentsHost = {
      switchToHttp: jest.fn().mockReturnValue({
        getResponse: () => mockResponse,
        getRequest: () => mockRequest,
      }),
    };
  });

  it('should forward custom payload fields (such as workspaces) on HttpException', () => {
    const conflictException = new ConflictException({
      statusCode: 409,
      error: 'MultipleWorkspacesFound',
      message: 'Multiple workspaces associated with this email.',
      workspaces: [
        { id: 'ws_1', name: 'Acme Corp', slug: 'acme', role: 'owner' },
        { id: 'ws_2', name: 'Beta Ltd', slug: 'beta', role: 'agent' },
      ],
    });

    filter.catch(conflictException, mockArgumentsHost);

    expect(mockResponse.status).toHaveBeenCalledWith(HttpStatus.CONFLICT);
    expect(mockResponse.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        statusCode: 409,
        error: 'MultipleWorkspacesFound',
        message: 'Multiple workspaces associated with this email.',
        workspaces: [
          { id: 'ws_1', name: 'Acme Corp', slug: 'acme', role: 'owner' },
          { id: 'ws_2', name: 'Beta Ltd', slug: 'beta', role: 'agent' },
        ],
        path: '/api/auth/login',
      }),
    );
  });

  it('should format standard string-message HttpExceptions correctly', () => {
    const notFoundException = new NotFoundException('Resource missing');

    filter.catch(notFoundException, mockArgumentsHost);

    expect(mockResponse.status).toHaveBeenCalledWith(HttpStatus.NOT_FOUND);
    expect(mockResponse.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        statusCode: 404,
        error: 'Not Found',
        message: 'Resource missing',
        path: '/api/auth/login',
      }),
    );
  });
});
