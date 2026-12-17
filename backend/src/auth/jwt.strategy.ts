
import {
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(private readonly prisma: PrismaService) {
    const jwtSecret = process.env.JWT_SECRET;

    if (!jwtSecret || jwtSecret.length < 32) {
      throw new Error(
        'JWT_SECRET must be configured and contain at least 32 characters',
      );
    }

    super({
      jwtFromRequest: ExtractJwt.fromExtractors([
        (request) => {
          const path =
            request?.originalUrl || request?.url || '';

          // Staff routes
          if (
            path.startsWith('/auth/staff-me') ||
            path.startsWith('/management') ||
            path.startsWith('/user') ||
            path.startsWith('/gate-duty') ||
            path.startsWith('/gate-operations') ||
            path.startsWith('/inmate') ||
            path.startsWith('/prison') ||
            path.startsWith('/visit-slots') 
            
          ) {
            return request?.cookies?.staffAccessToken;
          }

          // Notifications: accept either visitor or staff cookie
              if (path.startsWith('/notifications')) {
              const staffToken = request?.cookies?.staffAccessToken;
                const visitorToken = request?.cookies?.visitorAccessToken;
                            
              if (staffToken && visitorToken) {
                return null;
               }
              
                return staffToken || visitorToken || null;
              }

          // Visitor routes
          if (
            path.startsWith('/auth/visitor-me') ||
            path.startsWith('/visit')
          ) {
            return request?.cookies?.visitorAccessToken;
          }

          return null;
        },
      ]),
      ignoreExpiration: false,
      secretOrKey: jwtSecret,
    });
  }

  async validate(payload: {
    sub: string;
    email: string;
    role: string;
  }) {
    const user = await this.prisma.user.findUnique({
      where: {
        id: payload.sub,
      },
      include: {
        role: true,
      },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException(
        'Invalid or inactive account',
      );
    }

    return {
      userId: user.id,
      email: user.email,
      role: user.role.name,
    };
  }
}
