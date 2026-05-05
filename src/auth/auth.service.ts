import { BadRequestException, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import * as bcrypt from 'bcryptjs';
import { User } from '../schemas/user.schema';

@Injectable()
export class AuthService {
  constructor(
    @InjectModel(User.name) private userModel: Model<User>,
    private jwtService: JwtService,
  ) {}

  async register(registerDto: any) {
    const { password, fullName } = registerDto ?? {};
    const email = typeof registerDto?.email === 'string' ? registerDto.email.trim().toLowerCase() : '';
    if (!email || typeof password !== 'string' || !password) {
      throw new BadRequestException('Email and password are required.');
    }
    // Anyone may sign up as a Host or a Guest; any other value falls back to Guest.
    const role = registerDto.role === 'Host' ? 'Host' : 'Guest';

    const existingUser = await this.userModel.findOne({ email }).exec();
    if (existingUser) {
      throw new BadRequestException('User already exists');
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
      if (err?.code === 11000) throw new BadRequestException('User already exists');
      throw err;
    }
    return { message: 'User registered successfully' };
  }

  async login(loginDto: any) {
    const email = typeof loginDto?.email === 'string' ? loginDto.email.trim().toLowerCase() : '';
    const password = loginDto?.password;
    if (!email || typeof password !== 'string') {
      throw new BadRequestException('Invalid credentials');
    }

    const user = await this.userModel.findOne({ email }).exec();
    if (!user) {
      throw new BadRequestException('Invalid credentials');
    }

    const isPasswordValid = await bcrypt.compare(password, user.password);
    if (!isPasswordValid) {
      throw new BadRequestException('Invalid credentials');
    }

    const token = this.jwtService.sign(
      { id: user._id, role: user.role },
      { secret: process.env.JWT_SECRET }
    );

    return { token };
  }
}
