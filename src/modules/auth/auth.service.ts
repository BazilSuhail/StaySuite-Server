import {
  BadRequestException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import * as bcrypt from 'bcryptjs';
import { randomBytes } from 'crypto';
import { User } from '../../database/schemas/user.schema';

// Compared against when the email is unknown or has no hash, so response time does not reveal which emails exist.
const DUMMY_HASH = bcrypt.hashSync(randomBytes(16).toString('hex'), 10);

const GENERIC_REGISTER_ERROR = 'Could not create account with these details.';

// Length is counted in UTF-8 bytes, the unit bcrypt truncates on.
function isValidPasswordLength(password: string): boolean {
  const bytes = Buffer.byteLength(password, 'utf8');
  return bytes >= 8 && bytes <= 72;
}

@Injectable()
export class AuthService {
  constructor(
    @InjectModel(User.name) private userModel: Model<User>,
    private jwtService: JwtService,
  ) {}

  async register(registerDto: any) {
    const { password, fullName } = registerDto ?? {};
    const email =
      typeof registerDto?.email === 'string'
        ? registerDto.email.trim().toLowerCase()
        : '';
    if (!email || typeof password !== 'string' || !password) {
      throw new BadRequestException('Email and password are required.');
    }
    // bcrypt ignores bytes past 72, so a longer password would silently match a shorter one.
    if (!isValidPasswordLength(password)) {
      throw new BadRequestException(
        'Password must be between 8 and 72 characters.',
      );
    }
    if (typeof fullName !== 'string' || !fullName.trim()) {
      throw new BadRequestException('Full name is required.');
    }
    // Anyone may sign up as a Host or a Guest; any other value falls back to Guest.
    const role = registerDto.role === 'Host' ? 'Host' : 'Guest';

    const existingUser = await this.userModel.findOne({ email }).exec();
    if (existingUser) {
      throw new BadRequestException(GENERIC_REGISTER_ERROR);
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const newUser = new this.userModel({
      email,
      password: hashedPassword,
      fullName,
      role,
    });

    try {
      await newUser.save();
    } catch (err) {
      if (err?.code === 11000)
        throw new BadRequestException(GENERIC_REGISTER_ERROR);
      throw err;
    }
    return { message: 'User registered successfully' };
  }

  async login(loginDto: any) {
    const email =
      typeof loginDto?.email === 'string'
        ? loginDto.email.trim().toLowerCase()
        : '';
    const password = loginDto?.password;
    // Over-length passwords can never match (bcrypt truncates), so reject them before hashing.
    if (
      !email ||
      typeof password !== 'string' ||
      Buffer.byteLength(password, 'utf8') > 72
    ) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const user = await this.userModel.findOne({ email }).exec();
    // Always run one bcrypt compare, so unknown emails and legacy users without a hash take the same time.
    const isPasswordValid = await bcrypt.compare(
      password,
      user?.password || DUMMY_HASH,
    );
    if (!user || !user.password || !isPasswordValid) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const token = this.jwtService.sign(
      { id: user._id, role: user.role },
      { secret: process.env.JWT_SECRET },
    );

    return { token };
  }
}
