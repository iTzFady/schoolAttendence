using System.Security.Cryptography;
using System.Text;
using Amazon.Runtime;
using Amazon.S3;
using Amazon.S3.Model;
using Iftiqad.Application;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Options;

namespace Iftiqad.Infrastructure.Services;

public class StorageOptions
{
    /// <summary>"S3" for MinIO / R2 / S3, "Local" (default) stores files on disk and serves them through signed /api/v1/blob URLs.</summary>
    public string Provider { get; set; } = "Local";
    public string ServiceUrl { get; set; } = "http://localhost:9000";
    public string AccessKey { get; set; } = "";
    public string SecretKey { get; set; } = "";
    public string Bucket { get; set; } = "iftiqad";
    /// <summary>Local provider only: folder (relative to the content root, or absolute) where files are stored.</summary>
    public string RootPath { get; set; } = "App_Data/blob";
    /// <summary>Local provider only: base URL the phone uses to reach this API (for signed upload/download links).</summary>
    public string PublicBaseUrl { get; set; } = "http://localhost:5080";
    /// <summary>Local provider only: HMAC key for signed blob URLs. Falls back to Jwt:Key.</summary>
    public string SigningKey { get; set; } = "";
}

public static class BlobSignatures
{
    public static string Sign(string secret, string op, string key, long expiresUnix)
    {
        using var hmac = new HMACSHA256(Encoding.UTF8.GetBytes(secret));
        return Convert.ToHexString(hmac.ComputeHash(Encoding.UTF8.GetBytes($"{op}\n{key}\n{expiresUnix}"))).ToLowerInvariant();
    }

    public static bool Verify(string secret, string op, string key, long expiresUnix, string? signature)
    {
        if (string.IsNullOrEmpty(signature) || DateTimeOffset.UtcNow.ToUnixTimeSeconds() > expiresUnix) return false;
        var expected = Sign(secret, op, key, expiresUnix);
        return CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(expected), Encoding.UTF8.GetBytes(signature.ToLowerInvariant()));
    }

    public static bool IsSafeKey(string key) =>
        !string.IsNullOrWhiteSpace(key) && !key.StartsWith('/') && !key.Contains('\\') &&
        key.Split('/').All(part => part.Length > 0 && part != "." && part != "..");
}

/// <summary>Photos stay in a private S3-compatible bucket. The app only ever receives short-lived signed URLs.</summary>
public class S3FileStorage : IFileStorage
{
    private readonly AmazonS3Client _client;
    private readonly string _bucket;

    public S3FileStorage(IOptions<StorageOptions> options)
    {
        var o = options.Value;
        _bucket = o.Bucket;
        _client = new AmazonS3Client(new BasicAWSCredentials(o.AccessKey, o.SecretKey),
            new AmazonS3Config { ServiceURL = o.ServiceUrl, ForcePathStyle = true });
    }

    public string UploadUrl(string key, string contentType, TimeSpan ttl) => _client.GetPreSignedURL(new GetPreSignedUrlRequest
    {
        BucketName = _bucket,
        Key = key,
        Verb = HttpVerb.PUT,
        ContentType = contentType,
        Expires = DateTime.UtcNow.Add(ttl)
    });

    public string DownloadUrl(string key, TimeSpan ttl) => _client.GetPreSignedURL(new GetPreSignedUrlRequest
    {
        BucketName = _bucket,
        Key = key,
        Verb = HttpVerb.GET,
        Expires = DateTime.UtcNow.Add(ttl)
    });

    public async Task PutAsync(string key, byte[] content, string contentType, CancellationToken ct = default)
    {
        using var stream = new MemoryStream(content);
        await _client.PutObjectAsync(new PutObjectRequest { BucketName = _bucket, Key = key, InputStream = stream, ContentType = contentType }, ct);
    }

    public async Task<byte[]?> GetAsync(string key, CancellationToken ct = default)
    {
        try
        {
            using var response = await _client.GetObjectAsync(_bucket, key, ct);
            using var buffer = new MemoryStream();
            await response.ResponseStream.CopyToAsync(buffer, ct);
            return buffer.ToArray();
        }
        catch (AmazonS3Exception ex) when (ex.StatusCode == System.Net.HttpStatusCode.NotFound) { return null; }
    }

    public Task DeleteAsync(string key, CancellationToken ct = default) =>
        _client.DeleteObjectAsync(new DeleteObjectRequest { BucketName = _bucket, Key = key }, ct);
}

/// <summary>
/// Development / small-deployment storage. Files are written under a local folder and are only reachable through
/// time-limited HMAC-signed URLs served by /api/v1/blob/{key}. Never make the folder publicly reachable.
/// </summary>
public class LocalFileStorage : IFileStorage
{
    private readonly string _root;
    private readonly string _baseUrl;
    private readonly string _signingKey;

    public LocalFileStorage(IOptions<StorageOptions> options, IConfiguration config, IHostEnvironment env)
    {
        var o = options.Value;
        _root = Path.GetFullPath(Path.IsPathRooted(o.RootPath) ? o.RootPath : Path.Combine(env.ContentRootPath, o.RootPath));
        Directory.CreateDirectory(_root);
        _baseUrl = (o.PublicBaseUrl ?? "http://localhost:5080").TrimEnd('/');
        _signingKey = string.IsNullOrEmpty(o.SigningKey) ? config["Jwt:Key"] ?? "iftiqad-dev-blob-key" : o.SigningKey;
    }

    public string SigningKey => _signingKey;

    public static string PublicUrl(string baseUrl, string op, string key, long expiresUnix, string signature)
    {
        var encoded = string.Join('/', key.Split('/').Select(Uri.EscapeDataString));
        return $"{baseUrl.TrimEnd('/')}/api/v1/blob/{encoded}?op={op}&exp={expiresUnix}&sig={signature}";
    }

    public string UploadUrl(string key, string contentType, TimeSpan ttl)
    {
        var exp = DateTimeOffset.UtcNow.Add(ttl).ToUnixTimeSeconds();
        return PublicUrl(_baseUrl, "put", key, exp, BlobSignatures.Sign(_signingKey, "put", key, exp));
    }

    public string DownloadUrl(string key, TimeSpan ttl)
    {
        var exp = DateTimeOffset.UtcNow.Add(ttl).ToUnixTimeSeconds();
        return PublicUrl(_baseUrl, "get", key, exp, BlobSignatures.Sign(_signingKey, "get", key, exp));
    }

    private string Resolve(string key)
    {
        if (!BlobSignatures.IsSafeKey(key)) throw AppException.Invalid("Invalid file key");
        var path = Path.GetFullPath(Path.Combine(_root, key.Replace('/', Path.DirectorySeparatorChar)));
        if (!path.StartsWith(_root + Path.DirectorySeparatorChar, StringComparison.Ordinal)) throw AppException.Forbidden("Invalid file key");
        return path;
    }

    public async Task PutAsync(string key, byte[] content, string contentType, CancellationToken ct = default)
    {
        var path = Resolve(key);
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        var temp = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
        await File.WriteAllBytesAsync(temp, content, ct);
        File.Move(temp, path, overwrite: true);
    }

    public async Task<byte[]?> GetAsync(string key, CancellationToken ct = default)
    {
        var path = Resolve(key);
        return File.Exists(path) ? await File.ReadAllBytesAsync(path, ct) : null;
    }

    public Task DeleteAsync(string key, CancellationToken ct = default)
    {
        var path = Resolve(key);
        if (File.Exists(path)) File.Delete(path);
        return Task.CompletedTask;
    }
}
