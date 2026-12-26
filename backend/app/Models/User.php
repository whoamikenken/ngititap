<?php

declare(strict_types=1);

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;
use Illuminate\Support\Facades\DB;
use Laravel\Sanctum\HasApiTokens;

class User extends Authenticatable
{
    use HasApiTokens;
    use HasFactory;
    use HasUuids;
    use Notifiable;

    public $incrementing = false;

    protected $keyType = 'string';

    /**
     * @var list<string>
     */
    protected $fillable = [
        'name',
        'email',
        'phone',
        'password',
    ];

    /**
     * @var list<string>
     */
    protected $hidden = [
        'password',
        'remember_token',
    ];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'email_verified_at' => 'datetime',
            'password' => 'hashed',
        ];
    }

    /**
     * Retrieve this user's active clinic memberships via the SECURITY DEFINER PostgreSQL
     * helper so login can return all clinic roles without weakening table-level RLS.
     *
     * @return list<array{membership_id: string, clinic_id: string, clinic_slug: string, clinic_name: string, role: string, is_active: bool}>
     */
    public function activeClinicMemberships(): array
    {
        $rows = DB::select('SELECT * FROM get_user_clinic_memberships(?)', [$this->id]);

        return array_map(static fn (object $row): array => [
            'membership_id' => (string) $row->membership_id,
            'clinic_id' => (string) $row->clinic_id,
            'clinic_slug' => (string) $row->clinic_slug,
            'clinic_name' => (string) $row->clinic_name,
            'role' => (string) $row->role,
            'is_active' => (bool) $row->is_active,
        ], $rows);
    }
}
