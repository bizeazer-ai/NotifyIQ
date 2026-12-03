import crypto from 'crypto';

export interface DecryptedFlowRequest {
  decryptedBody: {
    version?: string;
    action: 'ping' | 'INIT' | 'data_exchange' | 'BACK' | string;
    screen?: string;
    data?: Record<string, any>;
    flow_token?: string;
  };
  aesKeyBuffer: Buffer;
  initialVectorBuffer: Buffer;
}

export class FlowDecryptionException extends Error {
  public readonly statusCode: number;

  constructor(message: string, statusCode: number = 421) {
    super(message);
    this.name = 'FlowDecryptionException';
    this.statusCode = statusCode;
  }
}

/**
 * Generates an RSA-2048 key pair in PEM format for Meta WhatsApp Dynamic Flows encryption.
 * Meta requires SPKI public key upload via POST /{PHONE_NUMBER_ID}/whatsapp_business_encryption.
 */
export function generateRsaKeyPairPem(): { publicKey: string; privateKey: string } {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: {
      type: 'spki',
      format: 'pem',
    },
    privateKeyEncoding: {
      type: 'pkcs8',
      format: 'pem',
    },
  });

  return { publicKey, privateKey };
}

/**
 * Decrypts an incoming Meta WhatsApp Flows Data Exchange request payload:
 * - `encrypted_aes_key`: base64 RSA-OAEP (SHA-256) encrypted 128-bit AES key
 * - `encrypted_flow_data`: base64 AES-128-GCM ciphertext + trailing 16-byte auth tag
 * - `initial_vector`: base64 16-byte / 12-byte IV
 */
export function decryptFlowDataExchangeRequest(
  body: {
    encrypted_aes_key: string;
    encrypted_flow_data: string;
    initial_vector: string;
  },
  privateKeyPem: string,
): DecryptedFlowRequest {
  const { encrypted_aes_key, encrypted_flow_data, initial_vector } = body;

  if (!encrypted_aes_key || !encrypted_flow_data || !initial_vector) {
    throw new FlowDecryptionException('Missing encrypted flow request fields', 400);
  }

  let aesKeyBuffer: Buffer;
  try {
    aesKeyBuffer = crypto.privateDecrypt(
      {
        key: crypto.createPrivateKey(privateKeyPem),
        padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
        oaepHash: 'sha256',
      },
      Buffer.from(encrypted_aes_key, 'base64'),
    );
  } catch (err: any) {
    // Meta expects HTTP 421 when the server fails to decrypt due to an outdated/mismatched public key
    throw new FlowDecryptionException(
      `Failed to decrypt AES key with workspace RSA private key: ${err?.message || 'Decryption error'}`,
      421,
    );
  }

  try {
    const flowDataBuffer = Buffer.from(encrypted_flow_data, 'base64');
    const initialVectorBuffer = Buffer.from(initial_vector, 'base64');
    const TAG_LENGTH = 16;

    if (flowDataBuffer.length <= TAG_LENGTH) {
      throw new Error('Encrypted flow payload too short');
    }

    const encryptedBody = flowDataBuffer.subarray(0, -TAG_LENGTH);
    const authTag = flowDataBuffer.subarray(-TAG_LENGTH);

    const decipher = crypto.createDecipheriv('aes-128-gcm', aesKeyBuffer, initialVectorBuffer);
    decipher.setAuthTag(authTag);

    const decryptedText = Buffer.concat([
      decipher.update(encryptedBody),
      decipher.final(),
    ]).toString('utf8');

    const decryptedBody = JSON.parse(decryptedText);

    return {
      decryptedBody,
      aesKeyBuffer,
      initialVectorBuffer,
    };
  } catch (err: any) {
    throw new FlowDecryptionException(
      `Failed to decrypt flow data payload: ${err?.message || 'Invalid ciphertext'}`,
      421,
    );
  }
}

/**
 * Encrypts a JSON response for Meta WhatsApp Dynamic Flows Data Exchange:
 * - Bitwise flips every byte of the incoming initial_vector (~byte)
 * - Encrypts JSON with AES-128-GCM and appends the 16-byte authentication tag
 * - Returns base64 string expected as raw `text/plain` response body
 */
export function encryptFlowDataExchangeResponse(
  responsePayload: Record<string, any>,
  aesKeyBuffer: Buffer,
  initialVectorBuffer: Buffer,
): string {
  const flippedIv = Buffer.from(initialVectorBuffer.map((byte) => ~byte & 0xff));
  const cipher = crypto.createCipheriv('aes-128-gcm', aesKeyBuffer, flippedIv);

  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(responsePayload), 'utf8'),
    cipher.final(),
    cipher.getAuthTag(),
  ]);

  return encrypted.toString('base64');
}

