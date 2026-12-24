import axios, { AxiosError, AxiosHeaders, AxiosAdapter, InternalAxiosRequestConfig } from "axios";
import { GHLApiClient } from "../../src/clients/ghl-api-client";
import { ContactTools } from "../../src/tools/contact-tools";
import { HighLevelV4Error } from "../../src/clients/contact-tags-v4";

describe("v4 contact tag read", () => {
  const config = { accessToken: "fixture-only", locationId: "fixture", baseUrl: "https://unit.invalid", version: "2021-07-28" };
  let client: GHLApiClient;
  let calls: InternalAxiosRequestConfig[];
  let body: unknown, status: number;
  const previous = axios.defaults.adapter;
  beforeEach(() => {
    calls = []; status = 200; body = { tags: [], total: 0 };
    const adapter: AxiosAdapter = async cfg => {
      calls.push(cfg);
      const res = { config: cfg, data: body, status, statusText: "", headers: new AxiosHeaders() };
      if (status >= 300) throw new AxiosError("private", "ERR_BAD_RESPONSE", cfg, undefined, res);
      return res;
    };
    axios.defaults.adapter = adapter;
    client = new GHLApiClient(config);
  });
  afterEach(() => { axios.defaults.adapter = previous; });
  it("registers, dispatches and isolates the read contract from normal traffic", async () => {
    const tools = new ContactTools(client);
    expect(tools.getToolDefinitions().filter(x => x.name === "list_contact_tags_v4")).toHaveLength(1);
    await expect(tools.executeTool("list_contact_tags_v4", {limit: 1})).resolves.toEqual(body);
    const read = calls[0];
    expect([read.method, read.url, read.params, read.headers.get("Version"), read.maxRedirects])
      .toEqual(["get","/contact-tags",{limit:1},"v4",0]);
    expect(read.headers.get("Authorization")).toBe("Bearer fixture-only");
    body = {contact:{id:"id"}};
    await client.getContact("id");
    expect(calls[1].headers.get("Version")).toBe(config.version);
  });
  it("passes through an opaque next token without using it as a URL", async () => {
    body = {tags:[{id:"1", name:"test", locationId:"fixture"}], total:2, nextPageToken:"a+/=&"};
    await expect(client.listContactTagsV4({limit:1})).resolves.toEqual(body);
    body = {tags:[], total:2};
    await client.listContactTagsV4({limit:1,pageToken:"a+/=&"});
    expect(calls[1].params).toEqual({limit:1,pageToken:"a+/=&"});
    expect(calls[1].url).toBe("/contact-tags");
  });
  it("rejects extra input, bad limits, and foreign location IDs", async () => {
    for (const input of [{limit:0}, {limit:101}, {limit:0.5}, {pageToken:""}, {locationId:"other"}]) {
      await expect(client.listContactTagsV4(input as any)).rejects.toThrow();
    }
    expect(calls).toHaveLength(0);
    body = {tags:[{id:"1", name:"x", locationId:"other"}], total:1};
    await expect(client.listContactTagsV4()).rejects.toThrow("location");
  });
  it("rejects malformed pages and repeated tokens", async () => {
    for (const fixture of [{tags:[]}, {tags:[{}],total:1}, {tags:[],total:-1},{tags:[],total:0,nextPageToken:"again"}]) {
      body = fixture;
      await expect(client.listContactTagsV4({pageToken:"again"})).rejects.toThrow();
    }
  });
  it("returns safe status and typed details, not messages containing account data", async () => {
    status = 422;
    const privateValue = "do-not-echo-fixture";
    body = {error:{code:"VALIDATION_ERROR",message:privateValue,details:{identifier:privateValue},resolution:privateValue}};
    const caught = await client.listContactTagsV4().catch(e => e);
    expect(caught).toBeInstanceOf(HighLevelV4Error);
    expect(caught).toMatchObject({status:422,code:"VALIDATION_ERROR",details:{identifier:"[redacted]"},hasResolution:true});
    expect(String(caught) + JSON.stringify(caught)).not.toContain(privateValue);
    expect(new HighLevelV4Error(401, {error:{code:privateValue}}).code).toBe("API_ERROR");
  });
});
