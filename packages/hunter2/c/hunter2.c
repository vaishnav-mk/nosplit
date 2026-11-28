/*
 * Glue between BearSSL's server engine and the TypeScript host.
 * One wasm instance serves one connection, so the context is a static and
 * memory is never freed; the host wipes linear memory when the connection ends.
 */
#include "bearssl.h"

#define H2_MAX_CHAIN 8
#define H2_OBUF_LEN (4096 + 85)
#define H2_EXPORT(name) __attribute__((export_name(#name)))

typedef struct {
	br_ssl_server_context sc;
	br_skey_decoder_context key;
	br_x509_certificate chain[H2_MAX_CHAIN];
	size_t len;
	unsigned char ibuf[BR_SSL_BUFSIZE_INPUT];
	unsigned char obuf[H2_OBUF_LEN];
} h2_ctx;

static h2_ctx ctx;
extern unsigned char __heap_base;
static uintptr_t heap_top = (uintptr_t)&__heap_base;

/* Server order, enforced: ChaCha20 runs about 2.5x faster than constant-time AES in wasm. */
static const uint16_t suites[] = {
	BR_TLS_ECDHE_ECDSA_WITH_CHACHA20_POLY1305_SHA256,
	BR_TLS_ECDHE_RSA_WITH_CHACHA20_POLY1305_SHA256,
	BR_TLS_ECDHE_ECDSA_WITH_AES_128_GCM_SHA256,
	BR_TLS_ECDHE_RSA_WITH_AES_128_GCM_SHA256,
	BR_TLS_ECDHE_ECDSA_WITH_AES_256_GCM_SHA384,
	BR_TLS_ECDHE_RSA_WITH_AES_256_GCM_SHA384
};

/* Bump allocator for the host's inputs; there is no free. */
H2_EXPORT(h2_alloc) void *
h2_alloc(size_t len)
{
	uintptr_t p = (heap_top + 15) & ~(uintptr_t)15;
	uintptr_t end = p + len;
	uintptr_t have = __builtin_wasm_memory_size(0) << 16;

	if (end < p) {
		return NULL;
	}
	if (end > have && __builtin_wasm_memory_grow(0, (end - have + 0xffff) >> 16) == (size_t)-1) {
		return NULL;
	}
	heap_top = end;
	return (void *)p;
}

/*
 * chain: concatenated DER certificates; lens: one length per certificate.
 * The chain buffer must outlive the context. The key and seed may be wiped
 * on return. Returns 0, or 1 bad arguments, 2 key not decodable (RSA, or EC
 * on P-256/P-384/P-521, raw or PKCS#8), 3 engine reset failed.
 */
H2_EXPORT(h2_new) int
h2_new(unsigned char *chain, const uint32_t *lens, size_t count,
	const unsigned char *key, size_t key_len,
	const unsigned char *seed, size_t seed_len)
{
	br_ssl_engine_context *eng = &ctx.sc.eng;
	int type;
	size_t i;

	if (count == 0 || count > H2_MAX_CHAIN || seed_len < 32) {
		return 1;
	}
	for (i = 0; i < count; i++) {
		ctx.chain[i].data = chain;
		ctx.chain[i].data_len = lens[i];
		chain += lens[i];
	}
	br_skey_decoder_init(&ctx.key);
	br_skey_decoder_push(&ctx.key, key, key_len);
	type = br_skey_decoder_key_type(&ctx.key);
	if (br_skey_decoder_last_error(&ctx.key) != 0 || type == 0) {
		return 2;
	}

	br_ssl_server_zero(&ctx.sc);
	br_ssl_engine_set_versions(eng, BR_TLS12, BR_TLS12);
	br_ssl_engine_set_suites(eng, suites, sizeof suites / sizeof suites[0]);
	br_ssl_engine_add_flags(eng, BR_OPT_NO_RENEGOTIATION | BR_OPT_ENFORCE_SERVER_PREFERENCES);
	br_ssl_engine_set_ec(eng, &br_ec_all_m31);
	br_ssl_engine_set_hash(eng, br_sha256_ID, &br_sha256_vtable);
	br_ssl_engine_set_hash(eng, br_sha384_ID, &br_sha384_vtable);
	br_ssl_engine_set_prf_sha256(eng, &br_tls12_sha256_prf);
	br_ssl_engine_set_prf_sha384(eng, &br_tls12_sha384_prf);
	br_ssl_engine_set_aes_ctr(eng, &br_aes_ct64_ctr_vtable);
	br_ssl_engine_set_ghash(eng, &br_ghash_ctmul64);
	br_ssl_engine_set_gcm(eng, &br_sslrec_in_gcm_vtable, &br_sslrec_out_gcm_vtable);
	br_ssl_engine_set_chacha20(eng, &br_chacha20_ct_run);
	br_ssl_engine_set_poly1305(eng, &br_poly1305_ctmul_run);
	br_ssl_engine_set_chapol(eng, &br_sslrec_in_chapol_vtable, &br_sslrec_out_chapol_vtable);

	if (type == BR_KEYTYPE_EC) {
		/* The decoder only yields P-256, P-384 and P-521, all in br_ec_all_m31. */
		br_ssl_server_set_single_ec(&ctx.sc, ctx.chain, count, br_skey_decoder_get_ec(&ctx.key),
			BR_KEYTYPE_SIGN, 0, &br_ec_all_m31, &br_ecdsa_i31_sign_asn1);
	} else {
		br_ssl_server_set_single_rsa(&ctx.sc, ctx.chain, count,
			br_skey_decoder_get_rsa(&ctx.key), BR_KEYTYPE_SIGN,
			&br_rsa_i31_private, &br_rsa_i31_pkcs1_sign);
	}

	br_ssl_engine_set_buffers_bidi(eng, ctx.ibuf, sizeof ctx.ibuf, ctx.obuf, sizeof ctx.obuf);
	br_ssl_engine_inject_entropy(eng, seed, seed_len);
	if (!br_ssl_server_reset(&ctx.sc)) {
		return 3;
	}
	return 0;
}

H2_EXPORT(h2_state) unsigned
h2_state(void)
{
	return br_ssl_engine_current_state(&ctx.sc.eng);
}

H2_EXPORT(h2_error) int
h2_error(void)
{
	return br_ssl_engine_last_error(&ctx.sc.eng);
}

H2_EXPORT(h2_len) size_t
h2_len(void)
{
	return ctx.len;
}

/* h2_X_buf() returns a pointer and leaves the length in h2_len(); h2_X_ack(n) consumes n bytes. */
#define H2_BUFFER(name) \
	H2_EXPORT(h2_##name##_buf) unsigned char * \
	h2_##name##_buf(void) \
	{ \
		return br_ssl_engine_##name##_buf(&ctx.sc.eng, &ctx.len); \
	} \
	H2_EXPORT(h2_##name##_ack) void \
	h2_##name##_ack(size_t n) \
	{ \
		br_ssl_engine_##name##_ack(&ctx.sc.eng, n); \
	}

H2_BUFFER(sendrec)
H2_BUFFER(recvrec)
H2_BUFFER(sendapp)
H2_BUFFER(recvapp)

H2_EXPORT(h2_flush) void
h2_flush(void)
{
	br_ssl_engine_flush(&ctx.sc.eng, 0);
}

H2_EXPORT(h2_close) void
h2_close(void)
{
	br_ssl_engine_close(&ctx.sc.eng);
}

H2_EXPORT(h2_server_name) const char *
h2_server_name(void)
{
	return br_ssl_engine_get_server_name(&ctx.sc.eng);
}
