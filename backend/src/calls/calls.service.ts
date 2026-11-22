import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Inject,
  GoneException,
} from '@nestjs/common';
import { CallDirection, CallStatus, Prisma, UserStatus } from '@prisma/client';
import { AuthUser } from '../common/auth-user';
import { PrismaService } from '../prisma/prisma.service';
import { CustomersService } from '../customers/customers.service';
import { CallQueryDto } from './dto/call-query.dto';
import { CompleteCallDto } from './dto/complete-call.dto';
import { CreateCallDto } from './dto/create-call.dto';
import { CreateCallNoteDto } from './dto/create-call-note.dto';
import { CreateRecordingDto } from './dto/create-recording.dto';
import { DialCallDto } from './dto/dial-call.dto';
import { TELEPHONY_PROVIDER, TelephonyProvider } from './telephony-provider';

const callSelect = {
  id: true,
  direction: true,
  status: true,
  startedAt: true,
  endedAt: true,
  durationSeconds: true,
  recordingConsent: true,
  createdAt: true,
  agent: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
      role: { select: { code: true } },
    },
  },
  customer: {
    select: { id: true, firstName: true, lastName: true, email: true, phone: true },
  },
  disposition: { select: { id: true, code: true, label: true } },
  recording: {
    where: { deletedAt: null },
    select: { id: true, durationSeconds: true, retentionUntil: true, createdAt: true },
  },
  notes: {
    where: { deletedAt: null },
    orderBy: { createdAt: 'desc' },
    take: 20,
    select: {
      id: true,
      body: true,
      createdAt: true,
      author: { select: { id: true, firstName: true, lastName: true } },
    },
  },
} satisfies Prisma.CallSelect;

@Injectable()
export class CallsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly customersService: CustomersService,
    @Inject(TELEPHONY_PROVIDER)
    private readonly telephony: TelephonyProvider,
  ) {}

  async list(actor: AuthUser, query: CallQueryDto) {
    const filters: Prisma.CallWhereInput[] = [
      { deletedAt: null },
      await this.getScope(actor),
    ];
    if (query.direction) filters.push({ direction: query.direction });
    if (query.status) filters.push({ status: query.status });
    if (query.customerId) filters.push({ customerId: query.customerId });
    if (query.agentId) filters.push({ agentId: query.agentId });
    if (query.search) {
      filters.push({
        OR: [
          {
            customer: {
              OR: [
                { firstName: { contains: query.search, mode: 'insensitive' } },
                { lastName: { contains: query.search, mode: 'insensitive' } },
                { phone: { contains: query.search, mode: 'insensitive' } },
                { email: { contains: query.search, mode: 'insensitive' } },
              ],
            },
          },
          {
            agent: {
              OR: [
                { firstName: { contains: query.search, mode: 'insensitive' } },
                { lastName: { contains: query.search, mode: 'insensitive' } },
              ],
            },
          },
          {
            disposition: {
              label: { contains: query.search, mode: 'insensitive' },
            },
          },
        ],
      });
    }
    const where: Prisma.CallWhereInput = { AND: filters };
    const orderBy: Prisma.CallOrderByWithRelationInput =
      query.sort === 'durationSeconds'
        ? { durationSeconds: query.order ?? 'desc' }
        : query.sort === 'status'
          ? { status: query.order ?? 'asc' }
          : { startedAt: query.order ?? 'desc' };
    const [data, total] = await this.prisma.$transaction([
      this.prisma.call.findMany({
        where,
        select: callSelect,
        orderBy,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.call.count({ where }),
    ]);
    return { data, page: query.page, limit: query.limit, total };
  }

  async getById(actor: AuthUser, callId: string) {
    const call = await this.prisma.call.findFirst({
      where: {
        id: callId,
        deletedAt: null,
        ...(await this.getScope(actor)),
      },
      select: callSelect,
    });
    if (!call) throw new NotFoundException('Call was not found.');
    return call;
  }

  async listDispositions() {
    return this.prisma.callDisposition.findMany({
      where: { isActive: true, deletedAt: null },
      select: { id: true, code: true, label: true, description: true },
      orderBy: { label: 'asc' },
    });
  }

  async create(actor: AuthUser, dto: CreateCallDto) {
    const customer = dto.customerId
      ? await this.customersService.getById(actor, dto.customerId)
      : null;
    if (dto.recordingConsent && !customer?.consentRecorded) {
      throw new BadRequestException(
        'Recording consent must be recorded on the customer before logging a recorded call.',
      );
    }
    if (dto.dispositionId) await this.assertDispositionActive(dto.dispositionId);
    const startedAt = dto.startedAt ? new Date(dto.startedAt) : new Date();
    if (startedAt.getTime() > Date.now()) {
      throw new BadRequestException('Call start time cannot be in the future.');
    }
    const durationSeconds = dto.durationSeconds ?? 0;
    const status = dto.status ?? CallStatus.COMPLETED;
    return this.prisma.call.create({
      data: {
        agentId: actor.id,
        customerId: dto.customerId ?? null,
        direction: dto.direction,
        status,
        startedAt,
        endedAt: new Date(startedAt.getTime() + durationSeconds * 1000),
        durationSeconds,
        dispositionId: dto.dispositionId ?? null,
        recordingConsent: dto.recordingConsent ?? false,
        ...(dto.notes?.trim()
          ? {
              notes: {
                create: {
                  body: dto.notes.trim(),
                  authorId: actor.id,
                },
              },
            }
          : {}),
      },
      select: callSelect,
    });
  }

  async dial(actor: AuthUser, dto: DialCallDto) {
    const customer = await this.customersService.getById(actor, dto.customerId);
    if (!customer.phone) {
      throw new BadRequestException('This customer does not have a phone number.');
    }
    if (dto.recordingConsent && !customer.consentRecorded) {
      throw new BadRequestException(
        'Recording consent must be recorded on the customer before recording a call.',
      );
    }
    const provider = await this.telephony.startCall(customer.phone);
    try {
      return await this.prisma.call.create({
        data: {
          agentId: actor.id,
          customerId: customer.id,
          direction: CallDirection.OUTBOUND,
          status: CallStatus.IN_PROGRESS,
          startedAt: new Date(),
          recordingConsent: dto.recordingConsent ?? false,
          providerCallId: provider.providerCallId,
        },
        select: callSelect,
      });
    } catch (error) {
      await this.telephony.endCall(provider.providerCallId);
      throw error;
    }
  }

  async complete(actor: AuthUser, callId: string, dto: CompleteCallDto) {
    const call = await this.prisma.call.findFirst({
      where: {
        id: callId,
        deletedAt: null,
        ...(await this.getScope(actor)),
      },
      select: {
        id: true,
        agentId: true,
        providerCallId: true,
        status: true,
        startedAt: true,
      },
    });
    if (!call) throw new NotFoundException('Call was not found.');
    if (call.status !== CallStatus.IN_PROGRESS) {
      throw new ConflictException('This call is no longer in progress.');
    }
    if (dto.dispositionId) await this.assertDispositionActive(dto.dispositionId);
    if (call.providerCallId) {
      await this.telephony.endCall(call.providerCallId);
    }
    const now = new Date();
    const status = dto.status ?? CallStatus.COMPLETED;
    return this.prisma.$transaction(async (transaction) => {
      const updated = await transaction.call.updateMany({
        where: {
          id: call.id,
          agentId: call.agentId,
          status: CallStatus.IN_PROGRESS,
          deletedAt: null,
        },
        data: {
          status,
          endedAt: now,
          durationSeconds: Math.max(
            0,
            Math.floor((now.getTime() - call.startedAt.getTime()) / 1000),
          ),
          ...(dto.dispositionId === undefined
            ? {}
            : { dispositionId: dto.dispositionId }),
        },
      });
      if (updated.count !== 1) {
        throw new ConflictException('This call has already been completed.');
      }
      if (dto.notes?.trim()) {
        await transaction.callNote.create({
          data: { callId, authorId: actor.id, body: dto.notes.trim() },
        });
      }
      return transaction.call.findFirstOrThrow({
        where: { id: callId },
        select: callSelect,
      });
    });
  }

  async addNote(actor: AuthUser, callId: string, dto: CreateCallNoteDto) {
    await this.getById(actor, callId);
    return this.prisma.callNote.create({
      data: { callId, authorId: actor.id, body: dto.body.trim() },
      select: {
        id: true,
        body: true,
        createdAt: true,
        author: { select: { id: true, firstName: true, lastName: true } },
      },
    });
  }

  async addRecording(actor: AuthUser, callId: string, dto: CreateRecordingDto) {
    const call = await this.getById(actor, callId);
    if (!call.recordingConsent) {
      throw new ForbiddenException('The call does not have recording consent.');
    }
    if (call.status === CallStatus.IN_PROGRESS) {
      throw new BadRequestException('A recording can be linked after the call ends.');
    }
    return this.prisma.callRecording.upsert({
      where: { callId },
      create: {
        callId,
        storageUri: dto.storageUri,
        durationSeconds: dto.durationSeconds,
        retentionUntil: dto.retentionUntil ? new Date(dto.retentionUntil) : null,
      },
      update: {
        storageUri: dto.storageUri,
        durationSeconds: dto.durationSeconds,
        retentionUntil: dto.retentionUntil ? new Date(dto.retentionUntil) : null,
        deletedAt: null,
      },
      select: {
        id: true,
        durationSeconds: true,
        retentionUntil: true,
        createdAt: true,
      },
    });
  }

  async getRecordingPlayback(actor: AuthUser, callId: string) {
    const call = await this.getById(actor, callId);
    if (!call.recordingConsent) {
      throw new ForbiddenException('The call does not have recording consent.');
    }
    const recording = await this.prisma.callRecording.findFirst({
      where: { callId, deletedAt: null },
      select: { durationSeconds: true, retentionUntil: true, storageUri: true },
    });
    if (!recording) throw new NotFoundException('No recording is available.');
    if (recording.retentionUntil && recording.retentionUntil <= new Date()) {
      throw new GoneException('The recording has passed its retention date.');
    }
    const playbackUrl = await this.telephony.getRecordingPlaybackUrl(
      recording.storageUri,
    );
    if (!playbackUrl) {
      throw new BadRequestException(
        'The configured storage location does not provide an HTTPS playback URL.',
      );
    }
    return {
      playbackUrl,
      durationSeconds: recording.durationSeconds,
      retentionUntil: recording.retentionUntil,
    };
  }

  async assertCallAccessible(actor: AuthUser, callId: string) {
    const call = await this.getById(actor, callId);
    return { id: call.id, customerId: call.customer?.id ?? null };
  }

  private async assertDispositionActive(dispositionId: string): Promise<void> {
    const disposition = await this.prisma.callDisposition.findFirst({
      where: { id: dispositionId, isActive: true, deletedAt: null },
      select: { id: true },
    });
    if (!disposition) {
      throw new BadRequestException('The selected disposition is unavailable.');
    }
  }

  async getScope(actor: AuthUser): Promise<Prisma.CallWhereInput> {
    if (actor.role === 'ADMIN') return {};
    if (actor.role === 'EMPLOYEE') return { agentId: actor.id };
    const memberships = await this.prisma.teamMember.findMany({
      where: { userId: actor.id, team: { deletedAt: null } },
      select: { teamId: true },
    });
    const teamIds = memberships.map(({ teamId }) => teamId);
    const agents = teamIds.length
      ? await this.prisma.teamMember.findMany({
          where: {
            teamId: { in: teamIds },
            user: {
              status: UserStatus.ACTIVE,
              deletedAt: null,
              role: { code: { not: 'ADMIN' } },
            },
          },
          select: { userId: true },
        })
      : [];
    return {
      agentId: {
        in: [...new Set([actor.id, ...agents.map(({ userId }) => userId)])],
      },
    };
  }
}
