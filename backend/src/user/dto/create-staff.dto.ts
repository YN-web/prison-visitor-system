
import {
  IsEmail,
  IsNotEmpty,
  IsString,
  IsUUID,
  MinLength,
  Matches,
  Length,
} from 'class-validator';

export class CreateStaffDto {
  @IsNotEmpty()
  @IsString()
  fullName: string;

  // Rwanda National ID: exactly 16 digits
  @IsNotEmpty()
  @IsString()
  @Matches(/^\d{16}$/, {
    message: 'National ID must contain exactly 16 digits',
  })
  nationalId: string;

  // Phone number: exactly 10 characters
  @IsNotEmpty()
  @IsString()
  @Length(10, 10, {
    message: 'Phone number must contain exactly 10 digits',
  })
  @Matches(/^\d{10}$/, {
    message: 'Phone number must contain only digits',
  })
  phoneNumber: string;

  @IsNotEmpty()
  @IsEmail()
  email: string;

  @IsNotEmpty()
  @IsString()
  @MinLength(8)
  @Matches(
    /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]+$/,
    {
      message:
        'Password must contain uppercase, lowercase, number, and special character',
    },
  )
  password: string;

  @IsNotEmpty()
  @IsString()
  roleName: string;

  @IsNotEmpty()
  @IsUUID()
  prisonId: string;
}
